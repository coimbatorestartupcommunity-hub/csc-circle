// @vitest-environment node
import type { PGlite } from "@electric-sql/pglite";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createTestDatabase } from "./helpers/database";

/**
 * csc_fulfill_confirmed_payment turns a paid order into a booking with one pass per person. It runs here on a real
 * database engine with every migration applied. The rule: someone who has paid gets the ticket.
 */
let db: PGlite;
const EVENT = "e0000000-0000-4000-8000-000000000001";
const BUYER = "priya@example.test";

beforeAll(async () => {
  db = await createTestDatabase();
}, 60_000);
afterAll(async () => { await db?.close(); });

let counter = 0;
beforeEach(async () => {
  counter = 0;
  await db.exec("begin");
  await db.exec(`insert into public.events(id,slug,title,category,description,starts_at,ends_at,location,capacity,registration_deadline,status,admission,registration_state,price_minor,settings)
    values ('${EVENT}','ticket-test','Founders Evening','networking','A test event for tickets.',now()+interval '7 days',now()+interval '7 days 3 hours','Coimbatore',10,now()+interval '5 days','published','paid','open',79900,
      '{"registrationMode":"rsvp","pricePerAttendee":"799","paymentGateway":"cashfree"}'::jsonb)`);
});
afterEach(async () => { await db.exec("rollback"); });

type Order = { id: string; order_reference: string; amount_paise: number };
async function newOrder(over: Record<string, unknown> = {}): Promise<Order> {
  counter += 1;
  const row: Record<string, unknown> = {
    order_reference: `CSC-ORD-TEST${String(counter).padStart(8, "0")}`,
    event_id: EVENT, full_name: "Priya Sharma", email: BUYER, whatsapp: "+919876543210", organization: "Sharma Labs",
    role: "Startup Founder / Co-Founder", attendee_count: 1, amount_paise: 79900, status: "pending",
    consent_payment_terms: true, consent_contact: true, payment_gateway: "cashfree", ...over,
  };
  const keys = Object.keys(row);
  const { rows } = await db.query<Order>(
    `insert into public.event_payment_orders(${keys.join(",")}) values (${keys.map((_, i) => `$${i + 1}`).join(",")}) returning id, order_reference, amount_paise::int`,
    keys.map((k) => row[k]),
  );
  return rows[0];
}
async function newPayment(order: Order, over: Record<string, unknown> = {}): Promise<string> {
  counter += 1;
  const row: Record<string, unknown> = {
    bank: "OTHER", direction: "CREDIT", currency: "INR", amount_paise: order.amount_paise, receiving_account_suffix: "CASHFREE",
    utr: `CF51149100${String(counter).padStart(5, "0")}`, transaction_time: new Date().toISOString(),
    transaction_info_raw: `CASHFREE upi CF1 UPIREF ${order.order_reference}`, sender_email: "cashfree.com",
    message_id: `cashfree:${counter}`, subject: "Cashfree payment", auth_status: "authenticated", ...over,
  };
  const keys = Object.keys(row);
  const { rows } = await db.query<{ id: string }>(
    `insert into public.event_payment_evidence(${keys.join(",")}) values (${keys.map((_, i) => `$${i + 1}`).join(",")}) returning id`,
    keys.map((k) => row[k]),
  );
  return rows[0].id;
}
type Answer = { ok: boolean; already_fulfilled?: boolean; paid_registration_id: string; primary_pass_id: string; attendee_count: number };
const confirm = async (order: Order, payment: string) =>
  (await db.query<{ r: Answer }>("select public.csc_fulfill_confirmed_payment($1,$2,'automated_worker','Cashfree upi payment') as r", [order.id, payment])).rows[0].r;
/** Tries to confirm and returns the reason it was refused. Nothing may be left behind. */
async function refusal(order: Order, payment: string): Promise<string> {
  await db.exec("savepoint attempt");
  try {
    await confirm(order, payment);
  } catch (error) {
    await db.exec("rollback to savepoint attempt");
    return (error as Error).message;
  }
  return "it was accepted";
}
const passes = async () => (await db.query<{ attendee_name: string; reference: string; pass_token: string; source_email: string; status: string; payment: string }>(
  "select attendee_name, reference, pass_token, source_email, status::text, payment::text from public.event_registrations where event_id=$1 order by created_at", [EVENT])).rows;
const statusOf = async (order: Order) => (await db.query<{ status: string }>("select status from public.event_payment_orders where id=$1", [order.id])).rows[0].status;
const emails = async () => (await db.query<{ recipient: string; payload: Record<string, unknown> }>("select recipient, payload from public.notifications where template_key='EventConfirmed'")).rows;

describe("a paid order becomes a ticket", () => {
  it("creates the booking, the pass, the audit trail and one confirmation email", async () => {
    const order = await newOrder();
    const answer = await confirm(order, await newPayment(order));
    expect(answer).toMatchObject({ ok: true, attendee_count: 1 });
    expect(await statusOf(order)).toBe("reconciled");
    const [pass, ...others] = await passes();
    expect(others).toEqual([]);
    expect(pass).toMatchObject({ attendee_name: "Priya Sharma", source_email: BUYER, status: "confirmed", payment: "paid" });
    expect(pass.reference).toMatch(/^CSC-EVT-[A-F0-9]{32}$/);
    expect(pass.pass_token).toMatch(/^[a-f0-9]{64}$/);
    const booking = (await db.query("select status::text, total_amount_paid::float, member_registration_id, email from public.paid_event_registrations where id=$1", [answer.paid_registration_id])).rows[0];
    expect(booking).toEqual({ status: "confirmed", total_amount_paid: 799, member_registration_id: answer.primary_pass_id, email: BUYER });
    expect(await emails()).toMatchObject([{ recipient: BUYER, payload: { eventTitle: "Founders Evening", totalAmountPaid: 799 } }]);
    const trail = (await db.query<{ event_type: string }>("select event_type from public.event_payment_events where order_id=$1", [order.id])).rows;
    expect(trail).toEqual([{ event_type: "payment_reconciled" }]);
  });

  it("gives every person of a group booking an own pass, in the order the names were given", async () => {
    const order = await newOrder({ attendee_count: 3, amount_paise: 239700, additional_attendee_names: "Arun Kumar \n  Mr. O'Neil, Jr.  " });
    const answer = await confirm(order, await newPayment(order));
    const people = await passes();
    expect(people.map((p) => p.attendee_name)).toEqual(["Priya Sharma", "Arun Kumar", "Mr. O'Neil, Jr."]);
    expect(new Set(people.map((p) => p.pass_token)).size).toBe(3);
    const first = (await db.query<{ attendee_name: string }>("select attendee_name from public.event_registrations where id=$1", [answer.primary_pass_id])).rows[0];
    expect(first.attendee_name).toBe("Priya Sharma");
  });

  it("sends every person of a group booking the own pass, and links it to no account but the buyer's", async () => {
    const buyer = "a0000000-0000-4000-8000-0000000000aa";
    await db.exec(`insert into auth.users(id,email,email_confirmed_at) values ('${buyer}','${BUYER}',now())`);
    const order = await newOrder({
      user_id: buyer, attendee_count: 4, amount_paise: 319600, additional_attendee_names: "Arun Kumar\nDivya\nPriya's Cousin",
      dietary_accessibility_notes: "We build a clinic app.\n\nOther attendees\n[Attendee 2] Arun Kumar | Arun@Example.test | +91 90000 00001 | Kumar Foods | Student\n[Attendee 3] Divya | not-an-address | +91 90000 00002 | Self | Other\n[Attendee 4] Priya's Cousin | priya@example.test | +91 90000 00003 | Self | Other",
    });
    await confirm(order, await newPayment(order));
    const { rows } = await db.query("select attendee_name, source_email, user_id from public.event_registrations where event_id=$1 order by created_at", [EVENT]);
    expect(rows).toEqual([
      { attendee_name: "Priya Sharma", source_email: BUYER, user_id: buyer },
      { attendee_name: "Arun Kumar", source_email: "arun@example.test", user_id: null },
      // An address that cannot work stays with the person who booked.
      { attendee_name: "Divya", source_email: BUYER, user_id: buyer },
      { attendee_name: "Priya's Cousin", source_email: BUYER, user_id: buyer },
    ]);
  });

  it("answers the same when the payment is reported twice, and creates nothing twice", async () => {
    const order = await newOrder({ attendee_count: 2, amount_paise: 159800, additional_attendee_names: "Arun Kumar" });
    const payment = await newPayment(order);
    const first = await confirm(order, payment);
    const second = await confirm(order, payment);
    expect(second).toMatchObject({ ok: true, already_fulfilled: true, primary_pass_id: first.primary_pass_id });
    expect(await passes()).toHaveLength(2);
    expect(await emails()).toHaveLength(1);
  });
});

describe("someone who has paid gets the ticket", () => {
  it.each([
    ["registration was closed by hand", "update public.events set registration_state='closed'"],
    ["registration is marked as full, and the person came from the waitlist", "update public.events set registration_state='full'"],
    ["the registration deadline passed while they were paying", "update public.events set registration_deadline=now()-interval '1 minute'"],
    ["the payment was found by the daily check after the event", "update public.events set starts_at=now()-interval '1 day', ends_at=now()-interval '20 hours'"],
    ["the event was hidden from the website", "update public.events set status='archived'"],
  ])("when %s", async (_, change) => {
    const order = await newOrder();
    await db.exec(`${change} where id='${EVENT}'`);
    expect(await confirm(order, await newPayment(order))).toMatchObject({ ok: true });
    expect(await passes()).toHaveLength(1);
  });

  it.each(["expired", "cancelled", "failed", "needs_review", "processing"])("when the order was already marked as %s", async (status) => {
    const order = await newOrder({ status, expires_at: new Date(Date.now() - 3_600_000).toISOString() });
    expect(await confirm(order, await newPayment(order))).toMatchObject({ ok: true });
    expect(await statusOf(order)).toBe("reconciled");
  });
});

describe("what still stops a ticket", () => {
  it("a cancelled event", async () => {
    const order = await newOrder();
    await db.exec(`update public.events set status='archived', cancelled_at=now() where id='${EVENT}'`);
    expect(await refusal(order, await newPayment(order))).toBe("The event was cancelled.");
    expect(await passes()).toEqual([]);
  });

  it("a full event: the last seat is never sold twice", async () => {
    await db.exec(`update public.events set capacity=2 where id='${EVENT}'`);
    const first = await newOrder();
    await confirm(first, await newPayment(first));
    const second = await newOrder({ email: "arun@example.test", full_name: "Arun Kumar", attendee_count: 2, amount_paise: 159800, additional_attendee_names: "Meena" });
    const payment = await newPayment(second);
    expect(await refusal(second, payment)).toBe("The event is full: 1 of 2 seats are taken and this booking needs 2.");
    expect(await passes()).toHaveLength(1);
    // The organisers add a seat, and the next check gives the ticket.
    await db.exec(`update public.events set capacity=3 where id='${EVENT}'`);
    expect(await confirm(second, payment)).toMatchObject({ ok: true });
  });

  it("a second payment by the same person", async () => {
    const first = await newOrder();
    await confirm(first, await newPayment(first));
    const second = await newOrder({ email: BUYER.toUpperCase() });
    expect(await refusal(second, await newPayment(second))).toContain("looks like a second payment");
    expect(await passes()).toHaveLength(1);
  });

  it("a payment that was used for another order", async () => {
    const first = await newOrder();
    const payment = await newPayment(first, { transaction_info_raw: "CASHFREE CSC-ORD-TEST00000001 CSC-ORD-TEST00000003" });
    await confirm(first, payment);
    const other = await newOrder({ email: "arun@example.test" });
    expect(await refusal(other, payment)).toContain("already matched to another order");
  });

  it.each([
    ["the wrong amount", { amount_paise: 100 }, "does not match order amount"],
    ["money that went out", { direction: "DEBIT" }, "direction is not CREDIT"],
    ["a payment nobody checked", { auth_status: "needs_review" }, "failed authentication"],
    ["a payment for a longer reference", { transaction_info_raw: "CASHFREE CSC-ORD-TEST00000001X" }, "does not name the order reference"],
    ["a reference inside another word", { transaction_info_raw: "CASHFREE FAKE-CSC-ORD-TEST00000001" }, "does not name the order reference"],
  ])("%s", async (_, over, reason) => {
    const order = await newOrder();
    expect(await refusal(order, await newPayment(order, over))).toContain(reason);
    expect(await statusOf(order)).toBe("pending");
    expect(await passes()).toEqual([]);
  });

  it.each([
    ["a name is missing", null],
    ["a name is only spaces and tabs", " \t \r\n\t"],
    ["the same name is given twice", "priya sharma"],
  ])("a group booking where %s, and nothing is saved", async (_, additional_attendee_names) => {
    const order = await newOrder({ attendee_count: 2, amount_paise: 159800, additional_attendee_names });
    expect(await refusal(order, await newPayment(order))).toContain("Pass generation invariant violation");
    expect(await passes()).toEqual([]);
    expect((await db.query("select id from public.paid_event_registrations")).rows).toEqual([]);
  });

  it("an order without accepted payment terms, and any other way to confirm", async () => {
    const order = await newOrder({ consent_payment_terms: false });
    expect(await refusal(order, await newPayment(order))).toContain("payment terms consent");
    for (const way of ["admin_manual", "user_utr_claim"]) {
      await db.exec("savepoint way");
      await expect(db.query("select public.csc_fulfill_confirmed_payment($1,$1,$2,'some note')", [order.id, way])).rejects.toThrow("Unknown way to confirm a payment");
      await db.exec("rollback to savepoint way");
    }
  });
});

describe("rules of the order table", () => {
  it("allows one open order per person and event", async () => {
    await newOrder();
    await db.exec("savepoint again");
    await expect(newOrder({ email: BUYER.toUpperCase() })).rejects.toThrow("idx_active_orders_per_email");
    await db.exec("rollback to savepoint again");
    await db.exec("update public.event_payment_orders set status='expired'");
    await expect(newOrder()).resolves.toBeTruthy();
  });

  it("does not name a private bank account", async () => {
    const order = await newOrder();
    const { rows } = await db.query("select payee_vpa, payee_name, expected_account_suffix, upi_uri from public.event_payment_orders where id=$1", [order.id]);
    expect(rows[0]).toEqual({ payee_vpa: null, payee_name: null, expected_account_suffix: null, upi_uri: null });
  });

  it("is closed to visitors and signed-in members", async () => {
    for (const role of ["anon", "authenticated"]) {
      await db.exec("savepoint closed");
      await expect(db.exec(`set role ${role}; select public.csc_fulfill_confirmed_payment('${EVENT}','${EVENT}')`)).rejects.toMatchObject({ code: "42501" });
      await db.exec("rollback to savepoint closed; reset role");
    }
  });
});
