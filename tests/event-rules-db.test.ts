// @vitest-environment node
import type { PGlite } from "@electric-sql/pglite";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createTestDatabase } from "./helpers/database";

/** The rules around events: free registration, hidden and cancelled events, reminders, ratings and who may sign in. */
let db: PGlite;
const EVENT = "e0000000-0000-4000-8000-0000000000f1";
const ADMIN = "a0000000-0000-4000-8000-000000000001";
const PRIYA = "a0000000-0000-4000-8000-000000000002";
const ARUN = "a0000000-0000-4000-8000-000000000003";

beforeAll(async () => { db = await createTestDatabase(); }, 60_000);
afterAll(async () => { await db?.close(); });

beforeEach(async () => {
  await db.exec("begin");
  await db.exec(`
    insert into auth.users(id,email,email_confirmed_at) values
      ('${ADMIN}','admin@example.test',now()), ('${PRIYA}','priya@example.test',now()), ('${ARUN}','arun@example.test',now());
    insert into public.admin_roles(user_id, role) values ('${ADMIN}','admin');
    insert into public.events(id,slug,title,category,description,starts_at,ends_at,location,capacity,status,admission,registration_state,format,max_attendees_per_registration,settings)
      values ('${EVENT}','free-test','Open Evening','networking','A free test event.',now()+interval '20 hours',now()+interval '23 hours','Coimbatore',4,'published','free','open','offline',3,'{"maxAttendeesPerRegistration":3}');
    delete from public.notifications;
  `);
});
afterEach(async () => { await db.exec("rollback"); });

const person = (over: Record<string, unknown> = {}) => ({
  full_name: "Priya Sharma", email: "priya@example.test", whatsapp: "+91 90000 00000", organization: "Sharma Labs", role: "Student",
  referral_source: "WhatsApp", notes: "A clinic app", consent_contact: true, ...over,
});
type Answer = { ok: boolean; already?: boolean; reason?: string; left?: number; limit?: number; pass_id?: string; booking_id?: string };
const join = async (over: Record<string, unknown> = {}, user = PRIYA) =>
  (await db.query<{ r: Answer }>("select public.csc_register_for_free_event($1,$2,$3::jsonb) as r", [EVENT, user, JSON.stringify(person(over))])).rows[0].r;
const passes = async () => (await db.query<{ id: string; attendee_name: string; source_email: string; user_id: string | null; status: string; pass_token: string }>(
  "select id, attendee_name, source_email, user_id, status::text, pass_token from public.event_registrations where event_id=$1 order by created_at", [EVENT])).rows;
const emails = async () => (await db.query<{ template_key: string; recipient: string | null; recipient_user_id: string | null; payload: Record<string, unknown> }>(
  "select template_key, recipient, recipient_user_id, payload from public.notifications where channel='email' order by created_at")).rows;
const setEvent = (change: string) => db.exec(`update public.events set ${change} where id='${EVENT}'`);
async function asUser<T>(user: string, sql: string, values: unknown[] = []): Promise<T> {
  await db.exec(`savepoint as_user; set local role authenticated; select set_config('request.jwt.claim.sub','${user}',true);`);
  try {
    return (await db.query<{ r: T }>(sql, values)).rows[0].r;
  } catch (error) {
    await db.exec("rollback to savepoint as_user");
    throw error;
  } finally {
    await db.exec("reset role");
  }
}

describe("registering for a free event", () => {
  it("keeps everything the person entered, and creates the pass", async () => {
    const answer = await join();
    expect(answer).toMatchObject({ ok: true, already: false });
    const booking = (await db.query("select full_name, email, whatsapp, organization, role::text, referral_source::text, dietary_accessibility_notes as notes, total_amount_paid::float as amount, status::text, member_registration_id, consent_contact from public.paid_event_registrations where id=$1", [answer.booking_id])).rows[0];
    expect(booking).toEqual({
      full_name: "Priya Sharma", email: "priya@example.test", whatsapp: "+91 90000 00000", organization: "Sharma Labs", role: "Student",
      referral_source: "WhatsApp", notes: "A clinic app", amount: 0, status: "confirmed", member_registration_id: answer.pass_id, consent_contact: true,
    });
    const [pass, ...others] = await passes();
    expect(others).toEqual([]);
    expect(pass).toMatchObject({ id: answer.pass_id, attendee_name: "Priya Sharma", source_email: "priya@example.test", user_id: PRIYA, status: "confirmed" });
    expect(pass.pass_token).toMatch(/^[a-f0-9]{64}$/);
  });

  it("does not send an email that says the seat is not confirmed", async () => {
    await join();
    expect((await emails()).map((email) => email.template_key)).not.toContain("EventRSVPReceived");
  });

  it("gives everybody in a group an own pass at the own address", async () => {
    await join({ others: [{ name: "Arun Kumar", email: "arun@example.test" }, { name: "Divya", email: "" }], additional_attendee_names: "Arun Kumar\nDivya" });
    expect((await passes()).map((pass) => [pass.attendee_name, pass.source_email, pass.user_id])).toEqual([
      ["Priya Sharma", "priya@example.test", PRIYA], ["Arun Kumar", "arun@example.test", null], ["Divya", "priya@example.test", null],
    ]);
    expect(new Set((await passes()).map((pass) => pass.pass_token)).size).toBe(3);
  });

  it("answers with the pass a person already has, also when somebody else booked it", async () => {
    const first = await join({ others: [{ name: "Arun Kumar", email: "arun@example.test" }] });
    expect(await join()).toMatchObject({ ok: true, already: true, pass_id: first.pass_id });
    const own = (await passes()).find((pass) => pass.source_email === "arun@example.test");
    expect(await join({ full_name: "Arun Kumar", email: "arun@example.test" }, ARUN)).toMatchObject({ ok: true, already: true, pass_id: own?.id });
    expect(await passes()).toHaveLength(2);
  });

  it("never gives a free pass for an event with an entry fee", async () => {
    await setEvent("admission='paid', price_minor=79900");
    expect(await join()).toEqual({ ok: false, reason: "paid" });
    expect(await passes()).toEqual([]);
  });

  it("stops at the last seat, and says how many are left", async () => {
    await join({ others: [{ name: "Arun Kumar", email: "a@example.test" }, { name: "Divya", email: "d@example.test" }] });
    expect(await join({ email: "x@example.test", others: [{ name: "Y", email: "y@example.test" }] }, ARUN)).toEqual({ ok: false, reason: "full", left: 1 });
    expect(await join({ email: "x@example.test" }, ARUN)).toMatchObject({ ok: true });
    await db.exec(`insert into auth.users(id,email,email_confirmed_at) values ('a0000000-0000-4000-8000-000000000009','z@example.test',now())`);
    expect(await join({ email: "z@example.test" }, "a0000000-0000-4000-8000-000000000009")).toEqual({ ok: false, reason: "full", left: 0 });
  });

  it("allows only as many seats per person as the event says", async () => {
    expect(await join({ others: ["B", "C", "D"].map((name) => ({ name, email: `${name}@example.test` })) })).toEqual({ ok: false, reason: "too_many", limit: 3 });
  });

  it.each([
    ["registration_state='closed'"],
    ["registration_deadline=now()-interval '1 minute'"],
  ])("is closed when %s, except for somebody with an offer from the waitlist", async (change) => {
    await setEvent(change);
    expect(await join()).toEqual({ ok: false, reason: "closed" });
    expect(await join({ invited: true })).toMatchObject({ ok: true });
  });

  it("is over when the event is over, and unknown while it is a draft or hidden", async () => {
    await setEvent("starts_at=now()-interval '3 hours', ends_at=now()-interval '1 minute'");
    expect(await join({ invited: true })).toEqual({ ok: false, reason: "closed" });
    for (const status of ["draft", "archived"]) {
      await setEvent(`status='${status}'`);
      expect(await join()).toEqual({ ok: false, reason: "not_found" });
    }
  });

  it("can only be used by the server", async () => {
    for (const role of ["anon", "authenticated"]) {
      await db.exec("savepoint closed");
      await expect(db.exec(`set local role ${role}; select public.csc_register_for_free_event('${EVENT}','${PRIYA}','{}')`)).rejects.toMatchObject({ code: "42501" });
      await db.exec("rollback to savepoint closed; reset role");
    }
  });
});

describe("a cancelled registration", () => {
  it("cancels the booking with its last pass, so the person can register again", async () => {
    await join({ others: [{ name: "Arun Kumar", email: "arun@example.test" }] });
    const [first, second] = await passes();
    const bookingStatus = async () => (await db.query<{ status: string }>("select status::text from public.paid_event_registrations order by created_at limit 1")).rows[0].status;
    await db.query("update public.event_registrations set status='cancelled' where id=$1", [first.id]);
    expect(await bookingStatus()).toBe("confirmed");
    await db.query("update public.event_registrations set status='cancelled' where id=$1", [second.id]);
    expect(await bookingStatus()).toBe("cancelled");
    expect(await join()).toMatchObject({ ok: true, already: false });
  });
});

describe("an event that is hidden from the website", () => {
  const scan = (token: string) => asUser<{ status: string; name?: string }>(ADMIN, "select public.csc_check_in($1,$2) as r", [EVENT, token]);

  it("still lets everybody with a pass in, and shows the name on the pass to the door staff", async () => {
    await join({ others: [{ name: "Arun Kumar", email: "arun@example.test" }] });
    await setEvent("status='archived'");
    const [, arun] = await passes();
    expect(await scan(arun.pass_token)).toMatchObject({ status: "valid", name: "Arun Kumar" });
    expect(await scan(arun.pass_token)).toMatchObject({ status: "already" });
  });

  it("still sends the reminder, but not when the event was cancelled", async () => {
    await join();
    await setEvent("status='archived', cancelled_at=now()");
    expect((await db.query<{ n: number }>("select public.csc_schedule_event_reminders() as n")).rows[0].n).toBe(0);
    await setEvent("cancelled_at=null");
    expect((await db.query<{ n: number }>("select public.csc_schedule_event_reminders() as n")).rows[0].n).toBe(1);
  });

  it("refuses the passes of a cancelled event", async () => {
    await join();
    await setEvent("status='archived', cancelled_at=now()");
    expect(await scan((await passes())[0].pass_token)).toMatchObject({ status: "revoked" });
  });
});

describe("the rating request after an event", () => {
  it("goes once to every person who was there, with or without an account, and never to anybody else", async () => {
    await join({ others: [{ name: "Guest One", email: "guest@example.test" }, { name: "Not There", email: "absent@example.test" }] });
    await db.exec(`update public.event_registrations set attendance='checked_in', status='checked_in' where attendee_name <> 'Not There'`);
    await setEvent("starts_at=now()-interval '5 hours', ends_at=now()-interval '2 hours'");
    await db.exec("delete from public.notifications");
    const run = async () => (await db.query<{ n: number }>("select public.csc_schedule_event_review_requests() as n")).rows[0].n;
    expect(await run()).toBe(2);
    expect(await run()).toBe(0);
    const requests = (await emails()).sort((a, b) => String(a.recipient).localeCompare(String(b.recipient)));
    expect(requests).toMatchObject([
      { template_key: "EventReviewRequest", recipient: "guest@example.test", recipient_user_id: null, payload: { eventTitle: "Open Evening", name: "Guest One" } },
      { template_key: "EventReviewRequest", recipient: "priya@example.test", recipient_user_id: PRIYA, payload: { eventTitle: "Open Evening", name: "Priya Sharma", phone: "+91 90000 00000" } },
    ]);
    expect(requests[0].payload).not.toHaveProperty("phone");
  });
});

describe("saving an event", () => {
  const payload = (over: Record<string, unknown> = {}) => ({
    title: "Pitch Night", slug: "pitch-night", description: "An evening with pitches.", category: "pitch-session", date: "2027-02-10", startTime: "18:00", endTime: "20:00",
    format: "offline", venueName: "TICEL Bio Park", admission: "paid", price: "499", currency: "INR", status: "draft", pricePerAttendee: "499", maxAttendeesPerRegistration: 5, capacity: "50", ...over,
  });
  const save = (over: Record<string, unknown>, id: string | null) => asUser<string>(ADMIN, "select public.csc_save_event($1::jsonb,$2) as r", [JSON.stringify(payload(over)), id]);
  const row = async (id: string) => (await db.query<{ status: string; registration_state: string; price_minor: number }>("select status::text, registration_state, price_minor from public.events where id=$1", [id])).rows[0];

  it("opens registration when a draft is published later", async () => {
    const id = await save({}, null);
    expect(await row(id)).toMatchObject({ status: "draft", registration_state: "coming-soon" });
    await save({ status: "published" }, id);
    expect(await row(id)).toEqual({ status: "published", registration_state: "open", price_minor: 49900 });
  });

  it("keeps registration closed when a published event is edited, and opens it again when 'completed' is taken back", async () => {
    const id = await save({ status: "published" }, null);
    await db.query("update public.events set registration_state='closed' where id=$1", [id]);
    await save({ status: "published", title: "Pitch Night 2027" }, id);
    expect((await row(id)).registration_state).toBe("closed");
    await save({ status: "published", completed: true }, id);
    expect((await row(id)).registration_state).toBe("completed");
    await save({ status: "published", completed: false }, id);
    expect((await row(id)).registration_state).toBe("open");
  });

  it("can edit an event while it is hidden, and shows it again when it is published", async () => {
    const id = await save({ status: "published" }, null);
    // Hiding has a button of its own. Saving the form can never hide an event by mistake.
    await expect(save({ status: "archived" }, id)).rejects.toThrow("invalid event");
    await db.query("update public.events set status='archived' where id=$1", [id]);
    await save({ status: "archived", title: "Pitch Night (members)" }, id);
    expect(await row(id)).toMatchObject({ status: "archived", registration_state: "open" });
    await save({ status: "published" }, id);
    expect((await row(id)).status).toBe("published");
  });

  it("refuses a paid event without a price", async () => {
    await expect(save({ price: "0", pricePerAttendee: "0" }, null)).rejects.toThrow("invalid price");
  });
});

describe("who may open the member area", () => {
  it.each([
    ["rejected", true], ["not_started", true], ["active", true], ["suspended", false], ["revoked", false],
  ])("a membership that is %s: %s", async (status, allowed) => {
    await db.exec(`insert into public.memberships(user_id,status) values ('${PRIYA}','${status}') on conflict (user_id) do update set status=excluded.status`);
    await db.exec(`grant usage on schema private to authenticated; grant execute on function private.account_allowed() to authenticated`);
    expect(await asUser<boolean>(PRIYA, "select private.account_allowed() as r")).toBe(allowed);
  });
});

describe("a request for a consultation", () => {
  const send = (over: Partial<Record<"name" | "phone" | "text", string>> = {}) =>
    db.query<{ r: string }>("select public.submit_consultation($1,'Sharma Labs',$2,'Priya@Example.test',$3) as r", [over.name ?? "Priya Sharma", over.phone ?? "+919000000000", over.text ?? "How do I find my first ten customers?"]);

  it("is stored once, with a reference", async () => {
    const reference = (await send()).rows[0].r;
    expect(reference).toMatch(/^CON-[0-9a-f-]{36}$/);
    expect((await send()).rows[0].r).toBe(reference);
    expect((await db.query("select full_name, email, status::text from public.consultation_submissions")).rows).toEqual([{ full_name: "Priya Sharma", email: "priya@example.test", status: "submitted" }]);
    expect((await emails()).map((email) => email.template_key).sort()).toEqual(["ConsultationAdminAlert", "ConsultationReceived"]);
  });

  it("accepts a long name", async () => {
    expect((await send({ name: "N".repeat(100) })).rows[0].r).toMatch(/^CON-/);
  });
});
