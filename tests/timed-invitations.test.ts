// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fakeAdmin, type Tables } from "./helpers/fake-admin";

const m = vi.hoisted(() => ({ allowed: true, activity: vi.fn(), requests: [] as { url: string; body: Record<string, unknown> | null }[], answer: { send: 200, cancel: 200 }, smtp: vi.fn(async () => ({ messageId: "gmail" })) }));
const db: Tables = {};
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => Object.assign(fakeAdmin(db, { unique: { admin_role_invitations: "normalized_email" } }), { auth: { admin: { listUsers: async () => ({ data: { users: [] }, error: null }) } } }) }));
vi.mock("@/lib/admin/administrators", () => ({ listAdministrators: async () => [{ email: "coimbatorestartup.ceo@gmail.com" }] }));
vi.mock("@/lib/admin/reserved-access", () => ({
  recordActivity: m.activity,
  reservedAccess: async () => (m.allowed ? { admin: { userId: "owner" }, refusal: null } : { admin: null, refusal: Response.json({ error: "reserved" }, { status: 403 }) }),
}));
vi.mock("@/lib/notifications/config", () => ({ emailConfiguration: () => ({ enabled: true, base: "https://csc.test", support: "team@example.com", from: "team@example.com", fromName: "CSC", localCapture: false }), validEmail: (value: string) => /@/.test(value) }));
vi.mock("nodemailer", () => ({ default: { createTransport: () => ({ sendMail: m.smtp }) }, createTransport: () => ({ sendMail: m.smtp }) }));

import { POST as inviteTeam } from "@/app/api/admin/invitations/team/route";
import { POST as act } from "@/app/api/admin/invitations/[invitationId]/route";
import { teamAccess } from "@/lib/team/access";
import { TEAM_ADDRESSES } from "@/lib/team/addresses";
import { toIstInput } from "@/lib/time";

const others = TEAM_ADDRESSES.filter((person) => person.email !== "coimbatorestartup.ceo@gmail.com").map(({ email, role }) => ({ email, role }));
const soon = () => toIstInput(Date.now() + 3 * 3_600_000);
const post = (body: object) => new Request("https://csc.test/api", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
const invite = async (body: object) => { const response = await inviteTeam(post(body)); return { status: response.status, body: (await response.json()) as { sent: number; failed: unknown[]; error: string } }; };
const change = async (id: unknown, action: string) => { const response = await act(post({ action }), { params: Promise.resolve({ invitationId: String(id) }) }); return { status: response.status, body: (await response.json()) as { note?: string; error?: string } }; };
const mails = () => m.requests.filter((one) => one.url.endsWith("/emails"));

beforeEach(() => {
  vi.clearAllMocks();
  Object.assign(m, { allowed: true, requests: [], answer: { send: 200, cancel: 200 } });
  for (const table of Object.keys(db)) delete db[table];
  vi.stubEnv("RESEND_API_KEY", "key");
  vi.stubEnv("RESEND_FROM_EMAIL", "csc@example.com");
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    m.requests.push({ url, body: init?.body ? JSON.parse(String(init.body)) : null });
    return Response.json({ id: `mail-${m.requests.length}` }, { status: url.endsWith("/cancel") ? m.answer.cancel : m.answer.send });
  }));
});

describe("inviting the whole team at a chosen time", () => {
  it("gives every email to Resend with the time, and counts the 72 hours from then", async () => {
    const at = soon();
    const { status, body } = await invite({ sendAt: at, people: TEAM_ADDRESSES.map(({ email, role }) => ({ email, role })) });
    expect([status, body.sent, body.failed]).toEqual([200, 9, []]);
    const time = Date.parse(`${at}:00+05:30`);
    expect(new Set(mails().map((mail) => mail.body!.scheduled_at))).toEqual(new Set([new Date(time).toISOString()]));
    // The person who has access already gets no email.
    expect(mails().flatMap((mail) => mail.body!.to)).not.toContain("coimbatorestartup.ceo@gmail.com");
    expect(db.admin_role_invitations.every((row) => Date.parse(String(row.expires_at)) === time + 72 * 3_600_000 && row.delivery_status === "smtp_accepted" && row.email_id)).toBe(true);
    const states = await teamAccess([], Date.now());
    expect(states.filter((row) => row.state.kind === "timed")).toHaveLength(9);
    // After that time they are normal invitations.
    expect((await teamAccess([], time + 1000)).filter((row) => row.state.kind === "invited")).toHaveLength(9);
  });
  it("sends at once without a time", async () => {
    expect((await invite({ sendAt: null, people: others.slice(0, 2) })).body.sent).toBe(2);
    expect(mails().every((mail) => !("scheduled_at" in mail.body!))).toBe(true);
  });
  it("never sends early by Gmail when Resend refuses the time", async () => {
    m.answer.send = 422;
    const { status } = await invite({ sendAt: soon(), people: others.slice(0, 1) });
    expect(status).toBe(503);
    expect(m.smtp).not.toHaveBeenCalled();
    expect(db.admin_role_invitations[0]).toMatchObject({ delivery_status: "failed", send_at: null });
  });
  it("refuses other people, strange addresses, the past and full access", async () => {
    expect((await invite({ sendAt: soon(), people: [{ email: "stranger@example.com", role: "admin" }] })).status).toBe(422);
    expect((await invite({ sendAt: toIstInput(Date.now() - 60_000), people: others.slice(0, 1) })).status).toBe(422);
    expect((await invite({ sendAt: null, people: [{ email: others[0].email, role: "super_admin" }] })).status).toBe(422);
    m.allowed = false;
    expect((await invite({ sendAt: null, people: others.slice(0, 1) })).status).toBe(403);
    expect(mails()).toHaveLength(0);
  });
  it("stops the waiting email when the invitation is withdrawn or sent earlier", async () => {
    await invite({ sendAt: soon(), people: others.slice(0, 2) });
    const [first, second] = db.admin_role_invitations;
    expect((await change(first.id, "revoke")).status).toBe(200);
    expect(first.status).toBe("revoked");
    expect((await change(second.id, "resend")).status).toBe(200);
    expect(m.requests.filter((one) => one.url.endsWith("/cancel"))).toHaveLength(2);
    expect(mails().at(-1)!.body).not.toHaveProperty("scheduled_at");
    expect(second).toMatchObject({ send_at: null, email_id: null, delivery_status: "smtp_accepted" });
  });
  it("tries again while Resend is still filing the email", async () => {
    await invite({ sendAt: soon(), people: others.slice(0, 1) });
    let tries = 0;
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({}, { status: ++tries < 3 ? 422 : 200 })));
    expect((await change(db.admin_role_invitations[0].id, "revoke")).body.note).toBeUndefined();
    expect(tries).toBe(3);
  });
  it("changes nothing when the waiting email cannot be stopped, and says so after a withdrawal", async () => {
    await invite({ sendAt: soon(), people: others.slice(0, 1) });
    const [row] = db.admin_role_invitations;
    const token = row.token_hash;
    m.answer.cancel = 500;
    expect((await change(row.id, "resend")).status).toBe(503);
    expect(row.token_hash).toBe(token);
    expect((await change(row.id, "revoke")).body.note).toMatch(/does not work/);
  });
});
