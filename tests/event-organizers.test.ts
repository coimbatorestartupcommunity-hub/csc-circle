import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const CSC = "7c5a9307-4483-4af1-929d-4388a4c92420";
const ROTARACT = "aa2b4beb-fd3f-47d6-b76d-9affd743172d";
const NEW_ORG = "11111111-1111-4111-8111-111111111111";
const EVENT = "22222222-2222-4222-8222-222222222222";
const ADMIN = { mode: "live", userId: "admin", roles: ["admin"], permissions: new Set(), displayName: "Admin" } as SignedInAdmin;

const state = vi.hoisted(() => ({
  organizations: [] as Record<string, unknown>[],
  settings: null as Record<string, unknown> | null,
  entries: [] as { paid_by: string }[],
  saved: [] as Record<string, unknown>[],
  saveError: null as { message: string } | null,
}));

/** Just enough of the query builder: filters are recorded, and the table decides what comes back. */
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: (table: string) => {
      const ids: Record<string, unknown[]> = {};
      const rows = () => {
        if (table === "collaboration_organizations") return state.organizations.filter((o) => !ids.id || ids.id.includes(o.id));
        if (table === "event_expenses") return state.entries.filter((e) => ids.paid_by?.includes(e.paid_by));
        return [];
      };
      const query: Record<string, unknown> = {
        select: () => query, eq: () => query, or: () => query, order: () => query,
        in: (column: string, values: unknown[]) => { ids[column] = values; return query; },
        maybeSingle: async () => ({ data: state.settings, error: null }),
        upsert: async (row: Record<string, unknown>) => { if (!state.saveError) state.saved.push(row); return { error: state.saveError }; },
        insert: async () => ({ error: null }),
        then: (resolve: (v: unknown) => unknown) => Promise.resolve({ data: rows(), error: null }).then(resolve),
      };
      return query;
    },
  }),
}));
vi.mock("@/lib/admin/gate", () => ({ can: () => true, getAdminContext: vi.fn() }));

import type { SignedInAdmin } from "../src/lib/admin/reserved-access";
import { loadOrganizerChoices, planOrganizers, saveOrganizers } from "../src/lib/finance/event-organizers";
import { loadFinanceSettings } from "../src/lib/finance/finance-settings";

const savedPartners = [
  { key: "csc", name: "Coimbatore Startup Community", logo: "builtin:csc" },
  { key: "rotaract_texcity", name: "Rotaract Club of Coimbatore Texcity", logo: "builtin:rotaract-texcity" },
];

beforeEach(() => {
  state.organizations = [
    { id: CSC, name: "Coimbatore Startup Community", slug: "csc-circle", logo_path: "/brand/csc-logo.png" },
    { id: ROTARACT, name: "Rotaract Club of Coimbatore Texcity", slug: "rotaract-club-of-coimbatore-texcity", logo_path: "collaboration-logos/61196fed-ab86-4a0e-b521-52417695bf45.webp" },
    { id: NEW_ORG, name: "New College", slug: "new-college", logo_path: "collaboration-logos/33333333-3333-4333-8333-333333333333.webp" },
  ];
  state.settings = null;
  state.entries = [];
  state.saved = [];
  state.saveError = null;
});

async function plan(eventId: string | null, ids: string[]) {
  const result = await planOrganizers(eventId, ids);
  if (result.error !== null) throw new Error(result.error);
  return result.plan;
}

describe("event organizers become the finance partners", () => {
  it("turns the chosen organizations into partners, with CSC first", async () => {
    const p = await plan(null, [NEW_ORG, CSC]);
    expect(p.partners).toEqual([
      { key: "csc", name: "Coimbatore Startup Community", logo: "builtin:csc", organizationId: CSC },
      { key: "new_college", name: "New College", logo: "collaboration-logos/33333333-3333-4333-8333-333333333333.webp", organizationId: NEW_ORG },
    ]);
    expect(p.names).toBe("Coimbatore Startup Community, New College");
    expect(await saveOrganizers({ id: EVENT, title: "Meet" }, ADMIN, p)).toBe(true);
    expect(state.saved[0]).toMatchObject({ event_id: EVENT, partners: p.partners });
  });

  it("keeps the key of an existing partner, because its expenses refer to it", async () => {
    state.settings = { partners: savedPartners, reimbursed_partners: ["rotaract_texcity"] };
    const p = await plan(EVENT, [CSC, ROTARACT, NEW_ORG]);
    expect(p.partners.map((x) => x.key)).toEqual(["csc", "rotaract_texcity", "new_college"]);
    expect(p.changed).toBe(true);
  });

  it("removes a partner without entries, and its reimbursement mark", async () => {
    state.settings = { partners: savedPartners, reimbursed_partners: ["rotaract_texcity"] };
    const p = await plan(EVENT, [CSC]);
    await saveOrganizers({ id: EVENT, title: "Meet" }, ADMIN, p);
    expect(state.saved[0]).toMatchObject({ reimbursed_partners: [] });
  });

  it("refuses to remove a partner that advanced money or has an adjustment", async () => {
    state.settings = { partners: savedPartners };
    state.entries = [{ paid_by: "rotaract_texcity" }];
    expect(await planOrganizers(EVENT, [CSC])).toMatchObject({ status: 409, error: expect.stringContaining("Rotaract Club of Coimbatore Texcity has advances") });
  });

  it("refuses a change on a closed event but lets the same organizers through without rewriting them", async () => {
    state.settings = { partners: savedPartners, closed_at: "2026-12-21T00:00:00Z" };
    expect(await planOrganizers(EVENT, [CSC, NEW_ORG])).toMatchObject({ status: 409 });
    expect(await saveOrganizers({ id: EVENT, title: "Meet" }, ADMIN, await plan(EVENT, [CSC, ROTARACT]))).toBe(true);
    expect(state.saved).toEqual([]);
  });

  it("refuses an organization that does not exist, and reports a failed save", async () => {
    expect(await planOrganizers(null, ["99999999-9999-4999-8999-999999999999"])).toMatchObject({ status: 422 });
    state.saveError = { message: "offline" };
    expect(await saveOrganizers({ id: EVENT, title: "Meet" }, ADMIN, await plan(null, [CSC]))).toBe(false);
  });

  it("follows a renamed organization until the event is closed", async () => {
    state.settings = { partners: [{ ...savedPartners[1], organizationId: ROTARACT }] };
    state.organizations[1].name = "Rotaract Texcity";
    expect((await loadFinanceSettings(EVENT)).partners[0].name).toBe("Rotaract Texcity");
    state.settings.closed_at = "2026-12-21T00:00:00Z";
    expect((await loadFinanceSettings(EVENT)).partners[0].name).toBe("Rotaract Club of Coimbatore Texcity");
  });

  it("preselects CSC for a new event and the saved partners for an existing one", async () => {
    expect(await loadOrganizerChoices(null)).toMatchObject({ selected: [CSC], locked: false });
    state.settings = { partners: savedPartners, closed_at: "2026-12-21T00:00:00Z" };
    expect(await loadOrganizerChoices(EVENT)).toMatchObject({ selected: [CSC, ROTARACT], locked: true });
  });
});
