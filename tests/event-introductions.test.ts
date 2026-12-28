// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Topic } from "@/lib/content/topics";
import { matchesFor, type Guest } from "@/lib/events/introductions";
import { createTestDatabase } from "./helpers/database";
import { fakeAdmin, type Tables } from "./helpers/fake-admin";

const m = vi.hoisted(() => ({ user: "u1" as string | null, own: ["11111111-1111-4111-8111-111111111111"] }));
const db: Tables = {};
const failing = new Set<string>();
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => fakeAdmin(db, { failing }) }));
vi.mock("@/lib/supabase/server", () => ({ getAuthUser: async () => (m.user ? { id: m.user } : null) }));
vi.mock("@/lib/services/member/services", () => ({ memberServices: { getRegistration: async (id: string) => ({ ok: m.own.includes(id) }) } }));
vi.mock("@/lib/services/member/discoverable", () => ({ fetchDiscoverableMember: async (id: string) => (id === "u2" ? { member_id: "u2", designation: "mentor", startup_name: "Bala Mills" } : null) }));

import { GET, POST } from "@/app/api/events/introductions/route";
import { introductionsForHosts } from "@/lib/events/introductions-store";

const guest = (id: string, lookingFor: Topic[], canHelpWith: Topic[] = []): Guest => ({ registrationId: id, userId: `user-${id}`, name: id, lookingFor, canHelpWith });
const R1 = "11111111-1111-4111-8111-111111111111", R2 = "22222222-2222-4222-8222-222222222222", R3 = "33333333-3333-4333-8333-333333333333";
const hour = 3_600_000, at = (ms: number) => new Date(Date.now() + ms).toISOString();
const post = async (body: object) => { const response = await POST(new Request("https://csc.test/api", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })); return { status: response.status, body: await response.json() }; };
const get = async (id = R1) => { const response = await GET(new Request(`https://csc.test/api?registration=${id}`)); return { status: response.status, body: await response.json() }; };

beforeEach(() => {
  m.user = "u1";
  failing.clear();
  for (const table of Object.keys(db)) delete db[table];
  db.events = [{ id: "e1", ends_at: at(hour), cancelled_at: null }];
  db.profiles = [{ id: "u1", looking_for: ["funding"], can_help_with: [] }];
  db.event_registrations = [
    { id: R1, user_id: "u1", event_id: "e1", attendee_name: "Asha", attendance: "not_attended", status: "confirmed" },
    { id: R2, user_id: "u2", event_id: "e1", attendee_name: "Bala", attendance: "checked_in", status: "confirmed" },
    { id: R3, user_id: "u3", event_id: "e1", attendee_name: "Chitra", attendance: "not_attended", status: "confirmed" },
  ];
  db.event_introductions = [
    { registration_id: R2, event_id: "e1", looking_for: ["design"], can_help_with: ["customers"] },
    { registration_id: R3, event_id: "e1", looking_for: ["customers"], can_help_with: ["customers"] },
  ];
});

describe("who should meet whom", () => {
  it("prefers people who can help, then people who need help, and says why", () => {
    const me = guest("me", ["customers"], ["design"]);
    const found = matchesFor(me, [me, guest("same", ["customers"]), guest("needs", ["design"]), guest("helps", ["jobs"], ["customers"]), guest("both", ["design"], ["customers"]), guest("none", ["jobs"])]);
    expect(found.map((one) => one.guest.name)).toEqual(["both", "helps", "needs"]);
    expect(found[0].reasons).toEqual(["Can help you with customers and sales", "Looks for help with design and branding, which you offer"]);
  });
  it("always gives three people when there are enough, never the guest itself or another ticket of the same account", () => {
    const everybody = Array.from({ length: 20 }, (_, i) => guest(`g${i}`, ["jobs"]));
    const twice = { ...guest("second-ticket", ["jobs"], ["jobs"]), userId: "user-g0" };
    for (const one of everybody) {
      const names = matchesFor(one, [...everybody, twice]).map((match) => match.guest.name);
      expect(names).toHaveLength(3);
      expect(names).not.toContain(one.name);
      if (one.name === "g0") expect(names).not.toContain("second-ticket");
    }
    // Without a better reason the guests are spread, so that not everybody runs to the same person.
    const most = Math.max(...everybody.map((target) => everybody.filter((one) => matchesFor(one, everybody).some((match) => match.guest.name === target.name)).length));
    expect(most).toBeLessThan(12);
  });
});

describe("the pass page", () => {
  it("starts with the choices of the profile, and shows names only after the check-in", async () => {
    expect((await get()).body.state).toMatchObject({ phase: "open", joined: false, lookingFor: ["funding"], people: [] });
    expect((await post({ action: "join", registrationId: R1, lookingFor: ["customers"], canHelpWith: ["design"] })).body.state).toMatchObject({ joined: true, checkedIn: false, people: [] });
    db.event_registrations[0].attendance = "checked_in";
    const { state } = (await get()).body;
    // Chitra agreed as well, but she has not arrived yet.
    expect(state.people).toEqual([{ name: "Bala", role: "Mentor / Industry Advisor", startup: "Bala Mills", profileUrl: "/members/u2", reasons: ["Can help you with customers and sales", "Looks for help with design and branding, which you offer"] }]);
  });
  it("changes the choices, and forgets them when the guest stops", async () => {
    await post({ action: "join", registrationId: R1, lookingFor: ["customers"], canHelpWith: [] });
    await post({ action: "join", registrationId: R1, lookingFor: ["jobs"], canHelpWith: [] });
    expect(db.event_introductions.filter((row) => row.registration_id === R1)).toMatchObject([{ looking_for: ["jobs"] }]);
    expect((await post({ action: "leave", registrationId: R1 })).body.state.joined).toBe(false);
    expect(db.event_introductions.some((row) => row.registration_id === R1)).toBe(false);
  });
  it("belongs to the person with the pass", async () => {
    expect((await get(R2)).status).toBe(403);
    expect((await post({ action: "leave", registrationId: R2 })).status).toBe(403);
    m.user = null;
    expect((await get()).status).toBe(403);
    expect(db.event_introductions).toHaveLength(2);
  });
  it("refuses wrong choices, unconfirmed passes and events that are over", async () => {
    expect((await post({ action: "join", registrationId: R1, lookingFor: [], canHelpWith: [] })).status).toBe(422);
    expect((await post({ action: "join", registrationId: R1, lookingFor: ["customers", "jobs", "design", "funding"], canHelpWith: [] })).status).toBe(422);
    db.event_registrations[0].status = "pending";
    expect((await post({ action: "join", registrationId: R1, lookingFor: ["jobs"], canHelpWith: [] })).status).toBe(409);
    db.event_registrations[0].status = "confirmed";
    db.events[0].ends_at = at(-hour);
    expect((await post({ action: "join", registrationId: R1, lookingFor: ["jobs"], canHelpWith: [] })).status).toBe(409);
    expect((await get()).body.state.phase).toBe("closed");
  });
  it("says so when nothing could be read or saved", async () => {
    failing.add("event_introductions");
    expect((await get()).status).toBe(503);
    expect((await post({ action: "join", registrationId: R1, lookingFor: ["jobs"], canHelpWith: [] })).status).toBe(503);
  });
  it("gives the hosts the list of everybody who is there", async () => {
    db.event_registrations[2].attendance = "checked_in";
    expect(await introductionsForHosts("e1")).toEqual({ joined: 2, guests: [{ name: "Bala", meets: [{ name: "Chitra", reason: expect.any(String) }] }, { name: "Chitra", meets: [{ name: "Bala", reason: "Can help you with customers and sales" }] }] });
  });
});

it("keeps the table closed for visitors and members", async () => {
  const real = await createTestDatabase();
  for (const role of ["anon", "authenticated"]) {
    await real.exec(`set role ${role}`);
    await expect(real.exec("select * from public.event_introductions")).rejects.toThrow(/permission denied/);
    await real.exec("reset role");
  }
}, 60_000);
