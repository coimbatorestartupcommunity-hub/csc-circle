// @vitest-environment node
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { hashWaitlistInviteToken } from "@/lib/events/waitlist";
import { fakeAdmin, type Tables } from "./helpers/fake-admin";

/** The three routes behind the event page: the status, registering for a free event, and opening a payment. */
let tables: Tables;
let failing: Set<string>;
let account: { id: string; email: string; email_confirmed_at: string | null } | null;
let paused: string | null;
let configured: boolean;
const registerFree = vi.fn();
const createPaymentOrder = vi.fn();
const ensureCashfreeCheckout = vi.fn();
const closeOrder = vi.fn();
const queueBookingEmails = vi.fn();
const teamAlert = vi.fn();
vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => fakeAdmin(tables, { failing, rpc: { csc_register_for_free_event: (args) => registerFree(args) } }) }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ auth: { getUser: async () => ({ data: { user: account } }) } }) }));
vi.mock("@/lib/rate-limit", async (original) => ({ ...(await original<typeof import("@/lib/rate-limit")>()), distributedRateLimit: async () => ({ allowed: true, retryAfter: 0 }) }));
vi.mock("@/lib/services/system-settings", () => ({ bookingPauseReason: async () => paused }));
vi.mock("@/lib/services/team-alerts", () => ({ dispatchTeamWhatsAppAlert: async (...a: unknown[]) => teamAlert(...a) }));
vi.mock("@/lib/events/booking-emails", () => ({ queueBookingEmails: async (...a: unknown[]) => queueBookingEmails(...a) }));
vi.mock("@/lib/payments/orders", () => ({ createPaymentOrder: (...a: unknown[]) => createPaymentOrder(...a) }));
vi.mock("@/lib/payments/cashfree-orders", () => ({ ensureCashfreeCheckout: (...a: unknown[]) => ensureCashfreeCheckout(...a), closeOrder: (...a: unknown[]) => closeOrder(...a) }));
vi.mock("@/lib/payments/cashfree", () => ({ isCashfreeConfigured: () => configured }));

import { GET as getStatus } from "@/app/api/events/[eventId]/registration-status/route";
import { POST as joinWaitlist } from "@/app/api/events/[eventId]/waitlist/route";
import { POST as postFree } from "@/app/api/events/register-free/route";
import { POST as postOrder } from "@/app/api/payments/create-order/route";

const EVENT = "948bfc48-c627-4b06-a665-5c2cd8226505";
const body = (over: Record<string, unknown> = {}) => ({
  eventId: EVENT, fullName: "Priya Sharma", email: "priya@example.test", whatsapp: "+91 98765 43210", organization: "Sharma Labs", role: "Student",
  attendeeCount: 1, consentContact: true, consentTerms: true, referralSource: "", notes: "A clinic app", ...over,
});
const request = (path: string, payload: unknown, origin = "https://csc.example") =>
  new NextRequest(`https://csc.example${path}`, { method: "POST", body: JSON.stringify(payload), headers: { "content-type": "application/json", origin, host: "csc.example" } });
const send = async (route: (r: NextRequest) => Promise<Response>, payload: unknown, origin?: string) => {
  const response = await route(request("/api/x", payload, origin));
  return { code: response.status, ...(await response.json()) };
};
const guest = { fullName: "Arun Kumar", email: "arun@example.test", whatsapp: "+91 90000 00001", organization: "Kumar Foods", role: "Other" };

beforeEach(() => {
  tables = {
    events: [{ id: EVENT, title: "Founders Evening", format: "offline", capacity: 3, status: "published", registration_state: "open", registration_deadline: null, ends_at: "2099-01-01T00:00:00Z", settings: { allowWaitlist: true } }],
    event_registrations: [], event_payment_orders: [], event_waitlist: [],
  };
  failing = new Set();
  account = { id: "user-1", email: "Priya@example.test", email_confirmed_at: "2026-01-01" };
  paused = null;
  configured = true;
  registerFree.mockReset().mockReturnValue({ ok: true, already: false, pass_id: "pass-1", reference: "CSC-EVT-1", booking_id: "booking-1" });
  createPaymentOrder.mockReset().mockResolvedValue({ ok: true, order: { id: "order-1", order_reference: "CSC-ORD-ABCDEF123456" } });
  ensureCashfreeCheckout.mockReset().mockResolvedValue({});
  closeOrder.mockReset();
  queueBookingEmails.mockReset();
  teamAlert.mockReset();
});

describe("registering for a free event", () => {
  it("stores every detail, sends the passes and tells the team once", async () => {
    const answer = await send(postFree, body({ attendeeCount: 2, additionalAttendees: [guest] }));
    expect(answer).toMatchObject({ code: 200, ok: true, reference: "CSC-EVT-1", passHref: "/profile/events/pass-1", message: expect.stringContaining("QR entry pass") });
    expect(answer.message).not.toMatch(/online|meeting/i);
    expect(registerFree).toHaveBeenCalledWith({
      p_event_id: EVENT, p_user_id: "user-1",
      p_booking: expect.objectContaining({
        full_name: "Priya Sharma", email: "priya@example.test", whatsapp: "+91 98765 43210", organization: "Sharma Labs", role: "Student", invited: false,
        additional_attendee_names: "Arun Kumar", notes: expect.stringContaining("[Attendee 2] Arun Kumar | arun@example.test"), others: [{ name: "Arun Kumar", email: "arun@example.test" }],
      }),
    });
    expect(queueBookingEmails).toHaveBeenCalledTimes(1);
    expect(teamAlert).toHaveBeenCalledTimes(1);
  });

  it("shows the pass a person already has, without a second email", async () => {
    registerFree.mockReturnValue({ ok: true, already: true, pass_id: "pass-1", reference: "CSC-EVT-1" });
    expect(await send(postFree, body())).toMatchObject({ code: 200, alreadyRegistered: true, passHref: "/profile/events/pass-1" });
    expect(queueBookingEmails).not.toHaveBeenCalled();
    expect(teamAlert).not.toHaveBeenCalled();
  });

  it.each([
    [{ reason: "full", left: 1 }, 409, "Only 1 seat is left for this event."],
    [{ reason: "full", left: 0 }, 409, "All seats for this event are taken."],
    [{ reason: "paid" }, 409, "This event has an entry fee. Please book your ticket on the event page."],
    [{ reason: "closed" }, 409, "Registration is not open for this event."],
    [{ reason: "too_many", limit: 3 }, 422, "One person can book up to 3 seats for this event."],
    [{ reason: "not_found" }, 404, "Event not found."],
  ])("explains %j", async (answer, code, error) => {
    registerFree.mockReturnValue({ ok: false, ...answer });
    expect(await send(postFree, body())).toEqual({ code, ok: false, error });
  });

  it("never says it worked when nothing was stored", async () => {
    registerFree.mockImplementation(() => { throw new Error("down"); });
    expect(await send(postFree, body())).toMatchObject({ code: 503, ok: false });
    expect(queueBookingEmails).not.toHaveBeenCalled();
  });
});

describe.each([["a free registration", postFree, registerFree], ["a ticket payment", postOrder, createPaymentOrder]] as const)("%s", (_, route, saved) => {
  it.each([
    ["nobody is signed in", () => { account = null; }, body(), 401, "sign in"],
    ["the account has only a mobile number", () => { account = { id: "u", email: "phone_919876543210@login.csc.internal", email_confirmed_at: "2026-01-01" }; }, body(), 403, "add your email address"],
    ["the email address is not confirmed", () => { account = { id: "u", email: "priya@example.test", email_confirmed_at: null }; }, body(), 403, "add your email address"],
    ["it is somebody else's address", () => undefined, body({ email: "other@example.test" }), 403, "priya@example.test"],
    ["a field is wrong", () => undefined, body({ whatsapp: "123" }), 422, "WhatsApp number"],
    ["bookings are paused", () => { paused = "Back tomorrow."; }, body(), 503, "Back tomorrow."],
  ])("is refused when %s", async (_reason, change, payload, code, message) => {
    change();
    expect(await send(route, payload)).toMatchObject({ code, ok: false, error: expect.stringContaining(message) });
    expect(saved).not.toHaveBeenCalled();
  });

  it("is refused from another website", async () => {
    expect(await send(route, body(), "https://evil.example")).toMatchObject({ code: 403 });
    expect(saved).not.toHaveBeenCalled();
  });

  it("accepts an offer from the waitlist only for the person, the event and the one seat it is for", async () => {
    const token = "w".repeat(43);
    const offer = { id: "w1", event_id: EVENT, email: "priya@example.test", status: "invited", invite_token_hash: hashWaitlistInviteToken(token), invite_expires_at: "2099-01-01T00:00:00Z" };
    tables.event_waitlist = [offer];
    expect(await send(route, body({ waitlistInviteToken: token }))).toMatchObject({ code: 200, ok: true });
    expect(await send(route, body({ waitlistInviteToken: token, attendeeCount: 2, additionalAttendees: [guest] }))).toMatchObject({ code: 422 });
    for (const change of [{ email: "arun@example.test" }, { event_id: "another" }, { status: "cancelled" }, { invite_expires_at: "2020-01-01T00:00:00Z" }]) {
      tables.event_waitlist = [{ ...offer, ...change }];
      expect(await send(route, body({ waitlistInviteToken: token }))).toMatchObject({ code: 403 });
    }
    expect(saved).toHaveBeenCalledTimes(1);
  });
});

describe("opening a ticket payment", () => {
  it("answers with the page to pay on", async () => {
    expect(await send(postOrder, body({ attendeeCount: 2, additionalAttendees: [guest] }))).toEqual({ code: 200, ok: true, order: { orderReference: "CSC-ORD-ABCDEF123456" } });
    expect(createPaymentOrder).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({
      userId: "user-1", email: "priya@example.test", attendeeCount: 2, additionalAttendeeNames: "Arun Kumar", consentPaymentTerms: true, waitlistInviteEventId: undefined,
      dietaryAccessibilityNotes: expect.stringMatching(/^A clinic app[\s\S]*\[Attendee 2\] Arun Kumar \| arun@example\.test/),
    }));
  });

  it("closes the order again when the payment page cannot be opened", async () => {
    ensureCashfreeCheckout.mockRejectedValue(new Error("down"));
    expect(await send(postOrder, body())).toMatchObject({ code: 502, ok: false, error: expect.stringContaining("You have not been charged") });
    expect(closeOrder).toHaveBeenCalledTimes(1);
  });

  it("is refused while Cashfree is not set up, and passes on the reason of the booking rules", async () => {
    configured = false;
    expect(await send(postOrder, body())).toMatchObject({ code: 503 });
    configured = true;
    createPaymentOrder.mockResolvedValue({ ok: false, status: 409, error: "All seats for this event are taken." });
    expect(await send(postOrder, body())).toEqual({ code: 409, ok: false, error: "All seats for this event are taken." });
  });
});

describe("the registration status", () => {
  const status = async (id = EVENT) => {
    const response = await getStatus(new Request("https://csc.example"), { params: Promise.resolve({ eventId: id }) });
    return { code: response.status, ...(await response.json()) };
  };
  const pass = (over: Record<string, unknown> = {}) => ({ id: "pass-1", event_id: EVENT, status: "confirmed", payment: "paid", pass_token: "t", source_email: "x@example.test", user_id: null, ...over });

  it("tells a visitor how many seats are free", async () => {
    account = null;
    tables.event_registrations = [pass(), pass({ id: "2", status: "checked_in" }), pass({ id: "3", status: "cancelled" })];
    expect(await status()).toEqual({ code: 200, ok: true, seatsLeft: 1, signedIn: false, email: null, registered: null });
    tables.events[0].capacity = null;
    expect(await status()).toMatchObject({ seatsLeft: null });
  });

  it.each([["by the account", { user_id: "user-1" }], ["by the email address, before the first sign-in", { source_email: "priya@example.test" }]])("finds the pass %s", async (_, change) => {
    tables.event_registrations = [pass(change)];
    expect(await status()).toMatchObject({ signedIn: true, email: "priya@example.test", registered: { state: "pass", passHref: "/profile/events/pass-1" } });
  });

  it("knows a payment that is being checked, and a registration that waits", async () => {
    tables.event_payment_orders = [{ id: "o", event_id: EVENT, email: "priya@example.test", user_id: null, status: "needs_review" }];
    expect(await status()).toMatchObject({ registered: { state: "payment_review" } });
    tables.event_payment_orders = [];
    tables.event_registrations = [pass({ user_id: "user-1", status: "pending_review", payment: "pending" })];
    expect(await status()).toMatchObject({ registered: { state: "pending" } });
  });

  it("asks an account without an email address for one, and never guesses when something cannot be read", async () => {
    account = { id: "user-1", email: "phone_919876543210@login.csc.internal", email_confirmed_at: "2026-01-01" };
    expect(await status()).toMatchObject({ signedIn: true, email: null });
    failing.add("event_registrations");
    expect(await status()).toMatchObject({ code: 503, ok: false });
    expect(await status("nope")).toMatchObject({ code: 404 });
  });
});

describe("joining the waitlist", () => {
  const join = async () => {
    const response = await joinWaitlist(request("/api/x", { fullName: "Priya Sharma", email: "priya@example.test", whatsapp: "98765 43210" }), { params: Promise.resolve({ eventId: EVENT }) });
    return { code: response.status, ...(await response.json()) };
  };
  it("is possible when the event is full or registration has closed, and not before", async () => {
    expect(await join()).toMatchObject({ code: 409, ok: false });
    tables.event_registrations = ["a", "b", "c"].map((id) => ({ id, event_id: EVENT, status: "confirmed", source_email: `${id}@example.test` }));
    expect(await join()).toEqual({ code: 200, ok: true });
    expect(tables.event_waitlist).toMatchObject([{ email: "priya@example.test", status: "waiting" }]);
    expect(await join()).toMatchObject({ code: 200, alreadyListed: true });
    tables.event_registrations = [];
    tables.event_waitlist = [];
    tables.events[0].registration_state = "closed";
    expect(await join()).toEqual({ code: 200, ok: true });
  });
  it("is not needed by somebody who has a pass", async () => {
    tables.events[0].registration_state = "closed";
    tables.event_registrations = [{ id: "a", event_id: EVENT, status: "confirmed", source_email: "priya@example.test" }];
    expect(await join()).toMatchObject({ code: 409, error: expect.stringContaining("already registered") });
  });
});
