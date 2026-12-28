// @vitest-environment node
/// <reference types="vite/client" />
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

const ID = "11111111-1111-4111-8111-111111111111";
const ORIGIN = "https://csc.test";
const state = vi.hoisted(() => ({ roles: ["admin"] as string[], log: [] as Record<string, unknown>[], touched: [] as string[] }));

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), revalidateTag: vi.fn(), cacheTag: vi.fn(), cacheLife: vi.fn(), unstable_cache: (fn: unknown) => fn }));
vi.mock("@/lib/admin/gate", async () => {
  const { permissionsFor } = await import("@/lib/admin/permissions");
  return {
    getAdminContext: async () => ({ mode: "live", userId: "u1", displayName: "Someone", roles: state.roles, permissions: permissionsFor(state.roles as never) }),
    can: (ctx: { permissions: Set<string> }, permission: string) => ctx.permissions.has(permission),
  };
});
// Only the activity log may be written when something is refused. Everything else counts as "touched".
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: (table: string) => {
      if (table !== "audit_logs") state.touched.push(table);
      return { insert: async (row: Record<string, unknown>) => { state.log.push(row); return { error: null }; } };
    },
    rpc: async (name: string) => { if (!/rate_limit/.test(name)) state.touched.push(name); return { data: { allowed: true, remaining: 5, retry_after: 0 }, error: null }; },
  }),
}));

import { RESERVED_MESSAGE, RESERVED_PERMISSIONS, rolePermissions, roleHasPermission, type AdminRole } from "@/lib/admin/permissions";

const root = join(process.cwd(), "src/app/api/admin");
const read = (path: string) => readFileSync(join(root, path, "route.ts"), "utf8");
const allRoutes = (readdirSync(root, { recursive: true }) as string[]).filter((file) => file.endsWith("route.ts")).map((file) => file.replace(/\/route\.ts$/, ""));

/** Everything only the Super Admin may do: the route, the method, the permission, and a request that is otherwise fine. */
const RESERVED: [route: string, method: "GET" | "POST" | "PATCH" | "DELETE", permission: string, request?: { query?: string; body?: unknown }][] = [
  ["community-data/export", "GET", "data.export", { query: "?format=pdf" }],
  ["members/export", "GET", "data.export"],
  ["events/registrations/export", "GET", "data.export", { query: `?event=${ID}` }],
  ["attendance/export", "GET", "data.export"],
  ["events/[eventId]/finance/report", "GET", "data.export"],
  ["payments/receipt/[orderReference]", "GET", "data.export"],
  ["agreements/[id]/pdf", "GET", "data.export"],
  ["events/[eventId]/finance/close", "POST", "finance.close", { body: { closed: true } }],
  ["events/[eventId]/finance/settings", "PATCH", "finance.close", { body: { pgTax: "1" } }],
  ["events/[eventId]/finance/package", "PATCH", "finance.close", { body: { enabled: true } }],
  ["events/[eventId]/finance/expenses/[expenseId]", "DELETE", "records.delete"],
  ["payments/delete", "POST", "records.delete", { body: { orderId: ID } }],
  ["delete-content", "POST", "records.delete", { body: { kind: "event", id: ID } }],
  ["contact-messages", "POST", "records.delete", { body: { id: ID, action: "delete" } }],
  ["whatsapp/support-requests", "POST", "records.delete", { body: { id: ID, action: "delete" } }],
  ["opportunities/[id]", "POST", "records.delete", { body: { action: "delete" } }],
  ["event-calendar/export", "GET", "data.export", { query: "?year=2027" }],
  ["partners/export", "GET", "data.export"],
  ["partners", "POST", "records.delete", { body: { action: "delete", id: ID } }],
  ["actions", "POST", "records.delete", { body: { kind: "delete_registration", target: ID, decision: "delete" } }],
  ["agreements", "POST", "agreements.manage", { body: {} }],
  ["agreements/[id]", "PATCH", "agreements.manage", { body: { action: "send" } }],
  ["agreements/[id]", "DELETE", "agreements.manage"],
  ["maintenance", "POST", "settings.manage", { body: { action: "update_website_maintenance", enabled: true } }],
  ["team-meetings", "POST", "meetings.manage", { body: { action: "send", id: ID } }],
  ["team-meetings/file", "POST", "meetings.manage"],
  ["roles", "POST", "roles.manage", { body: { action: "change", userId: ID, role: "admin" } }],
  ["invitations", "POST", "roles.manage", { body: { email: "someone@example.test", role: "admin" } }],
  ["invitations/[invitationId]", "POST", "roles.manage", { body: { action: "resend" } }],
];

type Handlers = Record<string, (request: Request, context: unknown) => Promise<Response>>;
const modules = import.meta.glob<Handlers>("../src/app/api/admin/**/route.ts");

async function call([route, method, , request]: (typeof RESERVED)[number]): Promise<Response> {
  const handlers = await modules[`../src/app/api/admin/${route}/route.ts`]();
  const url = `${ORIGIN}/api/admin/${route.replace(/\[\w+\]/g, ID)}${request?.query ?? ""}`;
  return handlers[method](
    new Request(url, { method, headers: { origin: ORIGIN, host: "csc.test", "content-type": "application/json" }, body: request?.body ? JSON.stringify(request.body) : undefined }),
    { params: Promise.resolve({ id: ID, eventId: ID, expenseId: ID, invitationId: ID, orderReference: "CSC-ORD-ABCDEFGH" }) },
  );
}

beforeEach(() => { state.roles = ["admin"]; state.log.length = 0; state.touched.length = 0; });

describe("full access belongs to one account", () => {
  it("no other role has a reserved permission, and the team role sees everything", () => {
    for (const role of Object.keys(rolePermissions) as AdminRole[]) {
      const reserved = RESERVED_PERMISSIONS.filter((permission) => roleHasPermission(role, permission));
      expect(reserved, role).toEqual(role === "super_admin" ? RESERVED_PERMISSIONS : []);
    }
    for (const permission of ["members.read", "registrations.read", "payments.verify", "audit.read", "settings.read"] as const) expect(roleHasPermission("admin", permission)).toBe(true);
  });

  it.each(RESERVED)("%s %s is refused for a normal administrator (%s)", async (...entry) => {
    const response = await call(entry as (typeof RESERVED)[number]);
    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({ error: RESERVED_MESSAGE, reserved: true });
    expect(state.log).toEqual([expect.objectContaining({ action: "access.refused", actor_id: "u1", target_id: entry[2] })]);
    expect(state.touched).toEqual([]);
  }, 30_000);

  it("names the person who can do it", () => {
    expect(RESERVED_MESSAGE).toBe("Only Vikash Saravanan, Chief Technology Officer and Technology Partner, can do this.");
  });

  it("every admin route checks who is asking", () => {
    // These two are for people who have an invitation but no role yet; they check the invitation instead.
    const byInvitation = ["invitations/accept", "invitations/exchange"];
    for (const route of allRoutes) {
      if (byInvitation.includes(route)) continue;
      expect(read(route), route).toMatch(/getAdminContext|reservedAccess|financeAccess|teamAccessTo/);
    }
  });

  it("a route that hands out a report or a list is on the reserved list", () => {
    const listed = new Set(RESERVED.map(([route]) => route));
    // Samples with made-up data, and files that administrators have to look at for their daily work.
    // The PDF of a team meeting opens only for the people who are invited to it.
    const harmless = ["team-meetings/file", "agreements/preview-pdf", "payments/samples/[kind]", "events/registrations/proof"];
    for (const route of allRoutes) {
      const code = read(route);
      if (!/attachment;|csvResponse|pdfDownload|"Content-Type": "application\/pdf"/.test(code) || harmless.includes(route) || route === "maintenance") continue;
      expect(listed.has(route), route).toBe(true);
    }
  });

  it("an invitation can never give full access", () => {
    expect(read("invitations")).toContain("z.enum(ASSIGNABLE_ROLES)");
    expect(read("roles")).toContain("z.enum(ASSIGNABLE_ROLES)");
  });
});
