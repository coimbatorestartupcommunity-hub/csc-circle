import { beforeEach, describe, expect, it, vi } from "vitest";

const EVENT_ID = "11111111-1111-4111-8111-111111111111";
const state = { status: "published" as string, updates: [] as unknown[], audits: [] as Record<string, unknown>[], found: true };

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), revalidateTag: vi.fn() }));
vi.mock("@/lib/redis/cache", () => ({ invalidatePublicContent: vi.fn(async () => undefined) }));
vi.mock("@/lib/admin/gate", () => ({
  getAdminContext: vi.fn(),
  can: (ctx: { permissions: Set<string> }, p: string) => ctx.permissions.has(p),
}));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: (table: string) => {
      if (table === "audit_logs") return { insert: async (row: Record<string, unknown>) => { state.audits.push(row); return { error: null }; } };
      return {
        select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: state.found ? { id: EVENT_ID, slug: "meet", title: "Meet", status: state.status } : null, error: null }) }) }),
        update: (patch: { status: string }) => ({
          eq: () => ({
            eq: async () => {
              state.updates.push(patch);
              state.status = patch.status;
              return { error: null };
            },
          }),
        }),
      };
    },
  }),
}));

import { getAdminContext } from "@/lib/admin/gate";
import { POST } from "../src/app/api/admin/events/[eventId]/visibility/route";

function call(visible: unknown, id = EVENT_ID) {
  return POST(
    new Request("https://csc.test/api/admin/events/x/visibility", {
      method: "POST",
      headers: { "Content-Type": "application/json", origin: "https://csc.test", host: "csc.test" },
      body: JSON.stringify({ visible }),
    }),
    { params: Promise.resolve({ eventId: id }) },
  );
}
const asAdmin = (perms: string[] = ["events.publish"]) =>
  vi.mocked(getAdminContext).mockResolvedValue({ mode: "live", userId: "u1", roles: ["event_manager"], permissions: new Set(perms) } as never);

describe("admin event hide / show", () => {
  beforeEach(() => {
    state.status = "published";
    state.updates = [];
    state.audits = [];
    state.found = true;
    vi.clearAllMocks();
  });

  it("hides a published event by archiving it and records an audit entry", async () => {
    asAdmin();
    const res = await call(false);
    expect(res.status).toBe(200);
    expect(state.status).toBe("archived");
    expect(state.audits[0]).toMatchObject({ action: "event.hidden", target_id: EVENT_ID, before: { status: "published" } });
  });

  it("shows a hidden event again", async () => {
    state.status = "archived";
    asAdmin();
    const res = await call(true);
    expect(res.status).toBe(200);
    expect(state.status).toBe("published");
    expect(state.audits[0]).toMatchObject({ action: "event.shown" });
  });

  it("is idempotent: hiding an already hidden event changes nothing", async () => {
    state.status = "archived";
    asAdmin();
    const res = await call(false);
    expect(await res.json()).toMatchObject({ ok: true, unchanged: true });
    expect(state.updates).toHaveLength(0);
    expect(state.audits).toHaveLength(0);
  });

  it("refuses to publish a draft through the show button", async () => {
    state.status = "draft";
    asAdmin();
    const res = await call(true);
    expect(res.status).toBe(409);
    expect(state.status).toBe("draft");
  });

  it("refuses callers without the publish permission", async () => {
    asAdmin(["events.read"]);
    expect((await call(false)).status).toBe(403);
    expect(state.status).toBe("published");
  });

  it("refuses when not signed in as a live admin", async () => {
    vi.mocked(getAdminContext).mockResolvedValue({ mode: "demo", userId: null, roles: [], permissions: new Set(["events.publish"]) } as never);
    expect((await call(false)).status).toBe(403);
  });

  it("rejects a malformed id or body and an unknown event", async () => {
    asAdmin();
    expect((await call(false, "not-a-uuid")).status).toBe(422);
    expect((await call("yes")).status).toBe(422);
    state.found = false;
    expect((await call(false)).status).toBe(404);
  });
});
