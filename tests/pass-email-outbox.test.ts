// @vitest-environment node
import { beforeEach, describe, expect, it } from "vitest";
import { ensureEventPassEmail } from "@/lib/admin/event-pass-email";
import { fakeAdmin, type Tables } from "./helpers/fake-admin";

/** Every confirmed pass gets one email, at the right address. */
let tables: Tables;
const PASS = { id: "pass-1", user_id: null, reference: "CSC-EVT-1", status: "confirmed", pass_token: "a".repeat(64), source_email: "guest@example.test", attendee_name: "Guest Buyer", paid_registration_id: null, event_id: "event-1" };
const send = () => ensureEventPassEmail(fakeAdmin(tables), "pass-1");
beforeEach(() => { tables = { event_registrations: [{ ...PASS }], notifications: [], paid_event_registrations: [], event_payment_orders: [], profiles: [] }; });

describe("the email with the event pass", () => {
  it("goes to the address of the registration, also for a guest without an account", async () => {
    expect(await send()).toEqual({ ok: true, queued: true });
    expect(tables.notifications).toMatchObject([{ template_key: "EventConfirmed", recipient: "guest@example.test", recipient_user_id: null, related_record_id: "pass-1", payload: { name: "Guest Buyer", reference: "CSC-EVT-1" } }]);
  });

  it("is queued once, however often it is asked for", async () => {
    await send();
    expect(await send()).toEqual({ ok: true, queued: true });
    expect(tables.notifications).toHaveLength(1);
  });

  it.each([
    ["the booking", "paid_event_registrations", { id: "booking-1", email: "booking@example.test", full_name: "Booker" }, { paid_registration_id: "booking-1" }, "booking@example.test"],
    ["the order that paid for it", "event_payment_orders", { status: "reconciled", paid_registration_id: "booking-1", email: "order@example.test", full_name: "Payer" }, { paid_registration_id: "booking-1" }, "order@example.test"],
    ["the account", "profiles", { id: "user-1", email: "account@example.test", full_name: "Member" }, { user_id: "user-1" }, "account@example.test"],
  ])("takes the address from %s when the pass has none, and keeps it on the pass", async (_, table, row, link, address) => {
    tables[table].push(row);
    Object.assign(tables.event_registrations[0], { source_email: null, attendee_name: null, ...link });
    expect(await send()).toEqual({ ok: true, queued: true });
    expect(tables.notifications[0]).toMatchObject({ recipient: address });
    expect(tables.event_registrations[0].source_email).toBe(address);
  });

  it("is not sent at all rather than to another buyer of the same event", async () => {
    tables.event_payment_orders.push({ status: "reconciled", event_id: "event-1", paid_registration_id: "somebody-else", email: "stranger@example.test", full_name: "Stranger" });
    Object.assign(tables.event_registrations[0], { source_email: null });
    expect(await send()).toEqual({ ok: false, queued: false });
    expect(tables.notifications).toEqual([]);
  });

  it("is tried again when the first attempt had no usable address, and only then", async () => {
    tables.notifications.push({ id: "n1", related_record_id: "pass-1", template_key: "EventConfirmed", status: "failed_permanent", last_error: "INVALID_RECIPIENT", recipient: "", created_at: "2026-01-01" });
    expect(await send()).toEqual({ ok: true, queued: true });
    expect(tables.notifications).toMatchObject([{ id: "n1", status: "queued", attempts: 0, recipient: "guest@example.test" }]);
    Object.assign(tables.notifications[0], { status: "failed_permanent", last_error: "SMTP_550" });
    expect(await send()).toEqual({ ok: true, queued: false });
    expect(tables.notifications[0].status).toBe("failed_permanent");
  });

  it.each([["cancelled", "a".repeat(64)], ["confirmed", null]])("is not sent for a registration that is %s with pass %s", async (status, pass_token) => {
    Object.assign(tables.event_registrations[0], { status, pass_token });
    expect(await send()).toEqual({ ok: false, queued: false });
  });
});
