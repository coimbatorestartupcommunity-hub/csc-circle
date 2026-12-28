// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fakeAdmin, type Row, type Tables } from "./helpers/fake-admin";
import { createTestDatabase } from "./helpers/database";

const m = vi.hoisted(() => ({ allowed: true, send: vi.fn(), activity: vi.fn(), schedule: vi.fn(), rpc: {} as Record<string, (args: Record<string, unknown>) => unknown> }));
const db: Tables = {};
const failing = new Set<string>();
const client = () => fakeAdmin(db, { failing, rpc: m.rpc, unique: { notifications: "dedupe_key" }, defaults: { team_meetings: () => ({ id: crypto.randomUUID(), status: "draft", revision: 0, decisions: "", tasks: [], notes_sent_at: null }) } });
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => client() }));
vi.mock("@/lib/supabase/submissions", () => ({ createSubmissionClient: () => client() }));
vi.mock("@/lib/notifications/config", () => ({ emailConfiguration: () => ({ enabled: true, admins: ["team@example.com"], base: "https://csc.test", support: "team@example.com" }), validEmail: (value: string) => /@/.test(value) }));
vi.mock("@/lib/notifications/email", async (original) => ({ ...(await original<object>()), sendCommunityEmail: m.send }));
vi.mock("@/lib/team/meeting-files", () => ({ meetingFile: async (path: string) => Buffer.from(path) }));
vi.mock("@/lib/notifications/schedule", () => ({ scheduleNotificationDelivery: m.schedule }));
vi.mock("@/lib/admin/reserved-access", () => ({
  reservedAccess: async () => m.allowed ? { admin: { userId: "owner" }, refusal: null } : { admin: null, refusal: Response.json({ error: "reserved" }, { status: 403 }) },
  recordActivity: m.activity,
}));

import { POST } from "@/app/api/admin/team-meetings/route";
import { ALL_PERMISSIONS, RESERVED_PERMISSIONS, rolePermissions, TEAM_MEETING_ACCESS } from "@/lib/admin/permissions";
import { dispatchNotifications } from "@/lib/notifications/dispatcher";
import { teamAccess } from "@/lib/team/access";
import { TEAM_ADDRESSES } from "@/lib/team/addresses";
import { calendarFile, renderTeamMeetingEmail } from "@/lib/team/meeting-email";
import { meetRoom, monthPlan, readMeetingForm } from "@/lib/team/meeting-rules";
import { listMeetings } from "@/lib/team/meetings";
import { toIstInput } from "@/lib/time";

const LINK = "https://meet.google.com/abc-defg-hij";
const everybody = TEAM_ADDRESSES.map((person) => person.email);
const inDays = (days: number) => toIstInput(Date.now() + days * 86_400_000);
const form = (more: object = {}) => ({ title: "CSC Team Meeting", purpose: "Plan of the month", agenda: "News\nNext event", start: inDays(5), minutes: 60, meetLink: LINK, recipients: everybody, accessNote: false, attachment: null, ...more });
const post = async (body: object) => {
  const response = await POST(new Request("https://csc.test/api/admin/team-meetings", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }));
  return { status: response.status, body: await response.json() as Record<string, unknown> };
};
const plan = async (more: object = {}) => String((await post({ action: "save", form: form(more) })).body.id);
const mails = (type?: string) => (db.notifications ?? []).filter((row) => !type || row.type === `team.meeting.${type}`);

beforeEach(() => {
  vi.clearAllMocks();
  m.allowed = true;
  failing.clear();
  for (const table of Object.keys(db)) delete db[table];
  db.team_meetings = [];
});

describe("the core team", () => {
  it("has ten addresses, with the new one of the Chief Community Officer", () => {
    expect(TEAM_ADDRESSES).toHaveLength(10);
    expect(new Set(everybody).size).toBe(10);
    expect(everybody).toContain("coimbatorestartup.cco@gmail.com");
    expect(everybody).not.toContain("coimbatorestartup.community@gmail.com");
  });
  it("gets roles without anything that is reserved for the Super Admin", () => {
    for (const { role } of TEAM_ADDRESSES) for (const reserved of RESERVED_PERMISSIONS) expect(rolePermissions[role]).not.toContain(reserved);
    expect(ALL_PERMISSIONS).toContain("meetings.manage");
    // Everybody on the list can open the page with the meetings.
    for (const { role } of TEAM_ADDRESSES) expect(TEAM_MEETING_ACCESS.some((permission) => rolePermissions[role].includes(permission)), role).toBe(true);
  });
  it("shows for every address whether it can be invited, waits, or has access", async () => {
    const later = new Date(Date.now() + 86_400_000).toISOString(), before = new Date(Date.now() - 1000).toISOString();
    const invitation = (email: string, more: Row) => ({ id: email, normalized_email: email, role: "admin", status: "pending", delivery_status: "smtp_accepted", expires_at: later, created_at: later, ...more });
    db.admin_role_invitations = [invitation(everybody[1], {}), invitation(everybody[2], { delivery_status: "failed" }), invitation(everybody[3], { expires_at: before }), invitation(everybody[4], { status: "revoked" })];
    const rows = await teamAccess([{ userId: "1", name: "A", email: everybody[0].toUpperCase(), roles: ["admin"], since: later, lastSignIn: null }]);
    expect(rows.slice(0, 6).map((row) => row.state.kind)).toEqual(["member", "invited", "undelivered", "expired", "ready", "ready"]);
  });
});

describe("planning", () => {
  it("reads every usual form of a Google Meet link and nothing else", () => {
    for (const text of [LINK, "meet.google.com/abc-defg-hij", `${LINK}?authuser=0`, `Video call link: ${LINK}\nOr dial: +91`]) expect(meetRoom(text), text).toBe(LINK);
    for (const text of ["", "https://zoom.us/j/123", "https://meet.google.com/", "https://notmeet.google.com/abc-defg-hij", "https://meet.google.com.example.com/abc-defg-hij"]) expect(meetRoom(text), text).toBeNull();
  });
  it("takes the time as Indian time and says what is missing", () => {
    const now = Date.parse("2026-12-29T00:00:00Z");
    const { values } = readMeetingForm(form({ start: "2027-01-09T19:00", minutes: 90 }), now);
    expect(values).toMatchObject({ startsAt: "2027-01-09T13:30:00.000Z", endsAt: "2027-01-09T15:00:00.000Z" });
    for (const [wrong, reason] of [[{ start: "2026-12-28T19:00" }, /already over/], [{ start: "" }, /date/], [{ recipients: [] }, /at least one/], [{ recipients: ["other@example.com"] }, /does not belong/], [{ meetLink: "https://zoom.us/j/1" }, /not a Google Meet link/], [{ purpose: "" }, /about/]] as const) expect(readMeetingForm(form(wrong), now).error).toMatch(reason);
  });
  it("counts the meetings of this month and the next in Indian time", () => {
    const at = (startsAt: string, status: "sent" | "cancelled" = "sent") => ({ startsAt, status });
    // 31 December, 20:00 in London is already 1 January in India.
    expect(monthPlan([at("2026-12-20T10:00:00Z"), at("2026-12-31T20:00:00Z"), at("2027-01-20T10:00:00Z"), at("2027-01-21T10:00:00Z", "cancelled")], Date.parse("2026-12-29T00:00:00Z"))).toEqual([{ month: "December 2026", planned: 1 }, { month: "January 2027", planned: 2 }]);
  });
  it("is only possible for the Super Admin", async () => {
    m.allowed = false;
    expect((await post({ action: "save", form: form() })).status).toBe(403);
    expect(db.team_meetings).toHaveLength(0);
  });
});

describe("sending", () => {
  it("saves without telling anybody, then invites all ten people with one click, and only once", async () => {
    const id = await plan();
    expect(mails()).toHaveLength(0);
    expect(await post({ action: "send", id })).toMatchObject({ status: 200, body: { emails: 10 } });
    expect(mails("invitation").map((row) => row.recipient).sort()).toEqual([...everybody].sort());
    expect(mails()[0].payload).toMatchObject({ name: "K. N. Reyash", meetLink: LINK });
    expect(m.schedule).toHaveBeenCalledTimes(1);
    expect((await post({ action: "send", id })).status).toBe(409);
    expect(mails()).toHaveLength(10);
  });
  it("needs the link, and stays a draft when the emails could not be stored", async () => {
    const without = await plan({ meetLink: "" });
    expect(await post({ action: "send", id: without })).toMatchObject({ status: 422 });
    const id = await plan();
    failing.add("notifications");
    expect((await post({ action: "send", id })).status).toBe(503);
    expect(db.team_meetings.map((row) => row.status)).toEqual(["draft", "draft"]);
    failing.clear();
    expect((await post({ action: "send", id })).status).toBe(200);
  });
  it("tells everybody about a new time, and does not send the old time any more", async () => {
    const id = await plan();
    await post({ action: "send", id });
    expect(await post({ action: "save", id, form: form({ start: inDays(6) }) })).toMatchObject({ status: 200, body: { emails: 10 } });
    expect(mails("updated")).toHaveLength(10);
    expect(mails("updated")[0].payload).toHaveProperty("previousStartsAt");
    const { meetingEmailIsCurrent } = await import("@/lib/team/meetings");
    expect(await meetingEmailIsCurrent(id, "TeamMeetingInvitation", mails("invitation")[0].payload)).toBe(false);
    expect(await meetingEmailIsCurrent(id, "TeamMeetingUpdated", mails("updated")[0].payload)).toBe(true);
  });
  it("invites only the new person when nothing else changed, and keeps the others on the list", async () => {
    const start = inDays(5);
    const id = await plan({ start, recipients: everybody.slice(0, 9) });
    await post({ action: "send", id });
    expect((await post({ action: "save", id, form: form({ start, recipients: everybody.slice(0, 9) }) })).body.error).toMatch(/Nothing was changed/);
    expect((await post({ action: "save", id, form: form({ start, recipients: everybody.slice(1) }) })).status).toBe(422);
    expect((await post({ action: "save", id, form: form({ start }) })).body.emails).toBe(1);
    expect(mails("invitation")).toHaveLength(10);
    expect(mails("updated")).toHaveLength(0);
  });
  it("sends one reminder a day, and a cancellation that ends everything", async () => {
    const id = await plan();
    expect((await post({ action: "remind", id })).status).toBe(409);
    await post({ action: "send", id });
    expect((await post({ action: "remind", id })).status).toBe(200);
    expect((await post({ action: "remind", id })).body.error).toMatch(/already sent/);
    expect((await post({ action: "delete", id })).status).toBe(409);
    expect((await post({ action: "cancel", id })).status).toBe(200);
    expect(mails("cancelled")).toHaveLength(10);
    for (const action of ["cancel", "remind", "send"]) expect((await post({ action, id })).status, action).toBe(409);
    expect((await post({ action: "save", id, form: form() })).status).toBe(409);
  });
  it("shows what became of each email and sends only the lost ones again", async () => {
    const id = await plan();
    await post({ action: "send", id });
    mails().forEach((row, index) => Object.assign(row, index === 0 ? { status: "failed_permanent", last_error: "EMAIL_BOUNCED" } : index === 1 ? { status: "failed_permanent" } : index === 2 ? { status: "sent" } : { status: "sent", delivered_at: "2026-12-29T00:00:00Z" }));
    const [meeting] = await listMeetings();
    expect(everybody.map((email) => meeting.delivery[email]).slice(0, 4)).toEqual(["returned", "failed", "sent", "delivered"]);
    expect((await post({ action: "retry", id })).body.emails).toBe(2);
    expect(mails()).toHaveLength(12);
  });
  it("keeps notes of a meeting that has started, and sends the same notes only once", async () => {
    const id = await plan();
    const notes = { decisions: "One event every month", tasks: [{ what: "Ask three colleges", who: everybody[2], until: "2027-01-15" }] };
    expect((await post({ action: "save_notes", id, notes })).status).toBe(409);
    await post({ action: "send", id });
    expect((await post({ action: "save_notes", id, notes })).body.error).toMatch(/not started/);
    db.team_meetings[0].starts_at = new Date(Date.now() - 60_000).toISOString();
    expect((await post({ action: "send_notes", id })).body.error).toMatch(/Save the notes first/);
    expect((await post({ action: "save_notes", id, notes: { ...notes, tasks: [{ ...notes.tasks[0], who: "other@example.com" }] } })).status).toBe(422);
    expect((await post({ action: "save_notes", id, notes })).status).toBe(200);
    expect(mails("notes")).toHaveLength(0);
    expect((await post({ action: "send_notes", id })).body.emails).toBe(10);
    expect((await post({ action: "send_notes", id })).body.error).toMatch(/already sent/);
    expect((await post({ action: "save_notes", id, notes: { ...notes, decisions: "One event every second month" } })).status).toBe(200);
    expect((await post({ action: "send_notes", id })).status).toBe(200);
    expect(mails("notes")).toHaveLength(20);
    const own = renderTeamMeetingEmail("TeamMeetingNotes", mails("notes").find((row) => row.recipient === everybody[2])!.payload as Record<string, unknown>).text;
    const other = renderTeamMeetingEmail("TeamMeetingNotes", mails("notes").find((row) => row.recipient === everybody[9])!.payload as Record<string, unknown>).text;
    expect(own).toContain("Your tasks:\n- Ask three colleges (E. R. Sharan, until Fri, 15 Jan");
    expect(other).not.toContain("Your tasks");
    expect(other).toContain("One event every month");
  });
  it("shows other administrators only the meetings they are invited to, and no drafts", async () => {
    const id = await plan({ recipients: [everybody[0]] });
    expect(await listMeetings(everybody[0])).toHaveLength(0);
    await post({ action: "send", id });
    expect(await listMeetings(everybody[0].toUpperCase())).toHaveLength(1);
    expect(await listMeetings(everybody[1])).toHaveLength(0);
    expect(await listMeetings("")).toHaveLength(0);
  });
  it("goes out through Resend with a calendar file and the chosen PDF", async () => {
    const id = await plan({ attachment: { path: `team-documents/${crypto.randomUUID()}.pdf`, name: "Briefing.pdf" }, accessNote: true });
    await post({ action: "send", id });
    const jobs = mails().map((row) => Object.assign(row, { lease_id: "lease", recipient_user_id: null }));
    Object.assign(m.rpc, { csc_claim_notifications: () => jobs, csc_email_budget_available: () => true, csc_begin_email_delivery: () => true, csc_finish_email_delivery: () => null, csc_finish_notification: ({ job, outcome }: Record<string, unknown>) => { jobs.find((row) => row.id === job)!.status = outcome; }, csc_release_notification_dispatch: () => null });
    m.send.mockImplementation(async (input: { to: string }) => ({ accepted: [input.to] }));
    vi.spyOn(globalThis, "setTimeout").mockImplementation(((run: () => void) => { queueMicrotask(run); return 0; }) as never);
    expect(await dispatchNotifications()).toMatchObject({ state: "processed", accepted: 10 });
    vi.restoreAllMocks();
    expect(m.send).toHaveBeenCalledTimes(10);
    expect(m.send.mock.calls[0][0]).toMatchObject({ to: everybody[0], viaResend: true, attachments: [{ filename: "team-meeting.ics" }, { filename: "Briefing.pdf", contentType: "application/pdf" }] });
    // Everybody reads about their own role only.
    const operations = m.send.mock.calls.find(([mail]) => mail.to === "coimbatorestartup.operations@gmail.com")![0];
    expect(operations.text).toContain("as Event Manager");
    expect(operations.text).not.toContain("Content Manager");
    expect(m.send.mock.calls[0][0].html).toContain(LINK);
  });
});

describe("the email", () => {
  const details = { meetingId: "11111111-1111-4111-8111-111111111111", revision: 2, name: "Asha", title: "Plan, <b>January</b>", purpose: "Ideas; questions", agenda: "- First topic\n2. Second topic that is so long that the line of the calendar file has to be continued in the next line ஒன்று இரண்டு", startsAt: "2027-01-09T13:30:00Z", endsAt: "2027-01-09T14:30:00Z", meetLink: LINK };
  it("names the date, time, topics and link, and shows typed text as text", () => {
    const { subject, html, text } = renderTeamMeetingEmail("TeamMeetingInvitation", details);
    expect(subject).toMatch(/9 Jan,? 2027/);
    for (const part of [html, text]) { expect(part).toMatch(/7:00.pm/i); expect(part).toContain(LINK); expect(part).toContain("First topic"); }
    expect(html).toContain("calendar.google.com");
    expect(html).not.toContain("<b>January</b>");
  });
  it("has no button to join after a cancellation", () => {
    const { html, text } = renderTeamMeetingEmail("TeamMeetingCancelled", details);
    expect(html).not.toContain(LINK);
    expect(text).not.toContain(LINK);
  });
  it("comes with a valid calendar entry that replaces an older one", () => {
    const file = calendarFile(details).content.toString();
    for (const line of file.split("\r\n")) expect(Buffer.byteLength(line)).toBeLessThanOrEqual(75);
    const joined = file.replace(/\r\n /g, "");
    for (const part of ["DTSTART:20270109T133000Z", "DTEND:20270109T143000Z", "SEQUENCE:2", `UID:team-meeting-${details.meetingId}@`, "SUMMARY:Plan\\, <b>January</b>", "இரண்டு"]) expect(joined).toContain(part);
  });
});

it("is protected in the database: only the server reads it, and nothing is sent without a link", async () => {
  const real = await createTestDatabase();
  const insert = (more: string) => real.exec(`insert into public.team_meetings(title,purpose,starts_at,ends_at,recipients,status,meet_link) values ('Meeting','Purpose',now(),now()+interval '1 hour',array['a@example.com'],${more})`);
  await insert("'draft',null");
  await insert(`'sent','${LINK}'`);
  await expect(insert("'sent',null")).rejects.toThrow();
  await expect(insert("'draft','https://example.com'")).rejects.toThrow();
  for (const role of ["anon", "authenticated"]) {
    await real.exec(`set role ${role}`);
    await expect(real.exec("select * from public.team_meetings")).rejects.toThrow(/permission denied/);
    await real.exec("reset role");
  }
  await real.close();
}, 120_000);
