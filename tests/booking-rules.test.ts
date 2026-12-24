// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fakeAdmin, type Row, type Tables } from "./helpers/fake-admin";

/** Opening the payment for a ticket: seats, prices, earlier bookings and names. No network, no real money. */
const closeOrder = vi.fn();
const settleCashfreePayment = vi.fn();
vi.mock("@/lib/payments/cashfree-orders", () => ({ closeOrder: (...a: unknown[]) => closeOrder(...a), settleCashfreePayment: (...a: unknown[]) => settleCashfreePayment(...a) }));
const paymentsClosed = vi.fn();
vi.mock("@/lib/payments/event-closed", () => ({ areEventPaymentsClosed: async () => paymentsClosed(), PAYMENTS_CLOSED_MESSAGE: "Payments for this event are closed." }));
vi.mock("server-only", () => ({}));

import { createPaymentOrder, type CreateOrderParams } from "@/lib/payments/orders";

const HOUR = 3_600_000;
const at = (offset: number) => new Date(Date.now() + offset).toISOString();
let tables: Tables;
let failing: Set<string>;
const EVENT: Row = {
  id: "event-1", title: "Founders Evening", status: "published", registration_state: "open", starts_at: at(24 * HOUR), ends_at: at(27 * HOUR), registration_deadline: null,
  admission: "paid", price_minor: 79900, price_per_attendee: 799, max_attendees_per_registration: 5, capacity: 10,
};
const pass = (over: Row = {}): Row => ({ id: `pass-${Math.random()}`, event_id: "event-1", status: "confirmed", source_email: "other@example.test", ...over });
const order = (over: Row = {}): Row => ({
  id: "order-1", order_reference: "CSC-ORD-OPEN00000001", event_id: "event-1", email: "priya@example.test", whatsapp: "+919876543210", user_id: "user-1", status: "pending",
  attendee_count: 1, amount_paise: 79900, created_at: at(-60_000), expires_at: at(20 * 60_000), ...over,
});
const book = (over: Partial<CreateOrderParams> = {}) =>
  createPaymentOrder(fakeAdmin(tables, { failing }), {
    eventId: "event-1", fullName: "Priya Sharma", email: "Priya@Example.test", whatsapp: "+91 98765 43210", organization: "Sharma Labs", role: "Student",
    attendeeCount: 1, consentPaymentTerms: true, userId: "user-1", ...over,
  });

beforeEach(() => {
  tables = { events: [{ ...EVENT }], event_registrations: [], paid_event_registrations: [], event_payment_orders: [], event_payment_events: [] };
  failing = new Set();
  closeOrder.mockReset().mockResolvedValue({ paid: false });
  settleCashfreePayment.mockReset();
  paymentsClosed.mockReset().mockReturnValue(false);
});

describe("opening the payment for a ticket", () => {
  it("takes the price from the event and keeps the details of the booking", async () => {
    const result = await book({ attendeeCount: 2, additionalAttendeeNames: "Arun Kumar", dietaryAccessibilityNotes: "A clinic app", referralSource: "WhatsApp" });
    expect(result).toMatchObject({ ok: true, order: { amount_paise: 159800, attendee_count: 2, email: "priya@example.test", user_id: "user-1", status: "pending", payment_gateway: "cashfree", additional_attendee_names: "Arun Kumar", referral_source: "WhatsApp" } });
    expect((result as { order: Row }).order.order_reference).toMatch(/^CSC-ORD-[0-9A-F]{12}$/);
    expect(tables.event_payment_events).toMatchObject([{ event_type: "order.created" }]);
  });

  it.each([
    ["is not published", { status: "draft" }],
    ["is hidden", { status: "archived" }],
    ["is free", { admission: "free" }],
    ["has closed registration", { registration_state: "closed" }],
    ["is past the registration deadline", { registration_deadline: at(-1000) }],
    ["is over", { starts_at: at(-5 * HOUR), ends_at: at(-1000) }],
  ])("is refused when the event %s", async (_, change) => {
    Object.assign(tables.events[0], change);
    expect(await book()).toEqual({ ok: false, status: 409, error: "Registration is not open for this event." });
    expect(tables.event_payment_orders).toEqual([]);
  });

  it("still works at the door, while the event is running", async () => {
    Object.assign(tables.events[0], { starts_at: at(-HOUR), ends_at: at(HOUR) });
    expect(await book()).toMatchObject({ ok: true });
  });

  it("lets a person with an offer from the waitlist book after registration has closed", async () => {
    Object.assign(tables.events[0], { registration_state: "closed", registration_deadline: at(-1000) });
    expect(await book({ waitlistInviteEventId: "event-1" })).toMatchObject({ ok: true });
    expect(await book({ email: "x@example.test", waitlistInviteEventId: "another-event" })).toMatchObject({ ok: false, status: 409 });
  });

  it("is refused when the finance of the event is closed, and when that cannot be read", async () => {
    paymentsClosed.mockReturnValue(true);
    expect(await book()).toMatchObject({ ok: false, status: 409, error: "Payments for this event are closed." });
    paymentsClosed.mockImplementation(() => { throw new Error("down"); });
    expect(await book()).toMatchObject({ ok: false, status: 503 });
  });

  it.each([
    ["a name is missing", { attendeeCount: 3, additionalAttendeeNames: "Arun" }, 422, "Please provide all 3 attendee names"],
    ["a name is given twice", { attendeeCount: 2, additionalAttendeeNames: "PRIYA SHARMA" }, 422, "distinct name"],
    ["more seats than one person may book", { attendeeCount: 6, additionalAttendeeNames: "A\nB\nC\nD\nE" }, 422, "One person can book up to 5 seats"],
    ["the terms are not accepted", { consentPaymentTerms: false }, 422, "accept"],
  ])("is refused when %s", async (_, change, status, message) => {
    expect(await book(change)).toMatchObject({ ok: false, status, error: expect.stringContaining(message) });
  });
});

describe("seats", () => {
  it("are never sold beyond the capacity", async () => {
    tables.event_registrations = [...Array.from({ length: 8 }, () => pass()), pass({ status: "checked_in" }), pass({ status: "cancelled" }), pass({ event_id: "another-event" })];
    expect(await book({ attendeeCount: 2, additionalAttendeeNames: "Arun" })).toEqual({ ok: false, status: 409, error: "Only 1 seat is left for this event." });
    expect(await book()).toMatchObject({ ok: true });
    tables.event_registrations.push(pass());
    expect(await book({ email: "new@example.test" })).toEqual({ ok: false, status: 409, error: "All seats for this event are taken." });
  });

  it("are held for somebody who is paying at this moment", async () => {
    tables.event_registrations = Array.from({ length: 9 }, () => pass());
    tables.event_payment_orders = [order({ email: "other@example.test", user_id: "user-2" })];
    expect(await book()).toMatchObject({ ok: false, status: 409, error: expect.stringContaining("being booked by someone else") });
    // A checkout that was opened long ago, or has run out, holds nothing.
    tables.event_payment_orders = [order({ email: "a@example.test", created_at: at(-HOUR) }), order({ email: "b@example.test", expires_at: at(-1000) }), order({ email: "c@example.test", status: "expired" })];
    expect(await book()).toMatchObject({ ok: true });
  });

  it("have no limit when the event has no capacity", async () => {
    tables.events[0].capacity = null;
    tables.event_registrations = Array.from({ length: 40 }, () => pass());
    expect(await book()).toMatchObject({ ok: true });
  });
});

describe("a person who has booked before", () => {
  it.each([
    ["a pass", "event_registrations", { source_email: "priya@example.test", status: "confirmed" }],
    ["a pass that waits for confirmation", "event_registrations", { source_email: "priya@example.test", status: "pending_review" }],
    ["a booking", "paid_event_registrations", { email: "priya@example.test", status: "confirmed" }],
  ])("is not charged again when there is %s", async (_, table, row) => {
    tables[table] = [{ id: "x", event_id: "event-1", ...row }];
    expect(await book()).toMatchObject({ ok: false, status: 409, error: expect.stringContaining("already registered") });
    expect(tables.event_payment_orders).toEqual([]);
  });

  it("can book again after the registration was cancelled", async () => {
    tables.event_registrations = [pass({ source_email: "priya@example.test", status: "cancelled" })];
    tables.paid_event_registrations = [{ id: "b", event_id: "event-1", email: "priya@example.test", status: "cancelled" }];
    expect(await book()).toMatchObject({ ok: true });
  });

  it("is not charged when the earlier bookings cannot be read", async () => {
    failing.add("paid_event_registrations");
    expect(await book()).toMatchObject({ ok: false, status: 503 });
    expect(tables.event_payment_orders).toEqual([]);
  });

  it("is told to wait while a payment is being checked", async () => {
    tables.event_payment_orders = [order({ status: "needs_review" })];
    expect(await book()).toMatchObject({ ok: false, status: 409, error: expect.stringContaining("Please do not pay again") });
  });

  it("continues the open order, and never somebody else's", async () => {
    tables.event_payment_orders = [order()];
    expect(await book()).toMatchObject({ ok: true, order: { id: "order-1" } });
    expect(await book({ userId: undefined, whatsappVerified: true })).toMatchObject({ ok: true, order: { id: "order-1" } });
    expect(await book({ userId: "user-2" })).toMatchObject({ ok: false, status: 409, error: expect.stringContaining("already open") });
    expect(await book({ userId: undefined, whatsappVerified: true, whatsapp: "+91 90000 00000" })).toMatchObject({ ok: false, status: 409 });
    expect(tables.event_payment_orders).toHaveLength(1);
  });

  it("gets a new order when the number of seats changes, and the old one is closed", async () => {
    const old = order();
    tables.event_payment_orders = [old];
    expect(await book({ attendeeCount: 2, additionalAttendeeNames: "Arun" })).toMatchObject({ ok: true, order: { amount_paise: 159800 } });
    expect(closeOrder).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ id: "order-1" }), "cancelled");
  });

  it("gets the ticket instead of a second bill when the old order was paid in the last moment", async () => {
    tables.event_payment_orders = [order({ expires_at: at(-1000) })];
    closeOrder.mockResolvedValue({ paid: true });
    expect(await book()).toMatchObject({ ok: false, status: 409, error: expect.stringContaining("already received your payment") });
    expect(settleCashfreePayment).toHaveBeenCalledTimes(1);
    expect(tables.event_payment_orders).toHaveLength(1);
  });
});

describe("a payment link that is sent on WhatsApp", () => {
  const validUntil = async (change: Row) => {
    Object.assign(tables.events[0], change);
    const result = await book({ linkValidForMinutes: 24 * 60 });
    return Date.parse(String((result as { order: Row }).order.expires_at)) - Date.now();
  };
  it("works for a day, but not longer than registration is open, and always long enough to pay", async () => {
    expect(await validUntil({ ends_at: at(72 * HOUR) })).toBeCloseTo(24 * HOUR, -4);
    tables.event_payment_orders = [];
    expect(await validUntil({ registration_deadline: at(3 * HOUR) })).toBeCloseTo(3 * HOUR, -4);
    tables.event_payment_orders = [];
    expect(await validUntil({ registration_deadline: at(60_000) })).toBeCloseTo(30 * 60_000, -4);
  });
});
