import { beforeEach, describe, expect, it, vi } from "vitest";
// The featured event ended on 19 Dec 2026; these tests describe the days before it.
vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-10T06:00:00Z") });

vi.mock("server-only", () => ({}));

const FUTURE = new Date(Date.now() + 10 * 24 * 60 * 60 * 1000).toISOString();
type Account = { account_id: string; email: string; full_name: string | null; verified: boolean; phone_only: boolean };
const state = {
  events: [] as Array<Record<string, unknown>>,
  /** What the database answers for the sender's number, best match first (tests/account-linking-database.test.ts covers that function). */
  accounts: [] as Account[],
};
const rpc = vi.fn(async (_name: string, _args: Record<string, unknown>) => ({ data: state.accounts, error: null }));
const createPaymentOrder = vi.fn();
const ensureCashfreeCheckout = vi.fn();

vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    rpc,
    from: () => {
      const chain: Record<string, unknown> = { then: (resolve: (v: unknown) => unknown) => resolve({ data: state.events }) };
      for (const m of ["select", "eq", "or", "gte", "order", "limit"]) chain[m] = () => chain;
      return chain;
    },
  }),
}));
vi.mock("@/lib/payments/orders", () => ({ createPaymentOrder: (...a: unknown[]) => createPaymentOrder(...a) }));
vi.mock("@/lib/payments/cashfree-orders", () => ({ ensureCashfreeCheckout: (...a: unknown[]) => ensureCashfreeCheckout(...a) }));
vi.mock("@/lib/payments/cashfree", () => ({
  isCashfreeConfigured: () => true,
  formatINR: (paise: number) => `₹${paise / 100}`,
}));

import { handleWhatsAppBooking } from "../src/lib/services/whatsapp-booking";

const women = { id: "e-women", title: "Women Entrepreneurs Networking Meet", slug: "women-entrepreneurs-networking-meet", starts_at: FUTURE, venue: "Living Room, Coimbatore", location: null, admission: "paid", price_minor: 79900 };
const other = { id: "e-other", title: "Founder Coffee", slug: "founder-coffee", starts_at: FUTURE, venue: null, location: "Coimbatore", admission: "free", price_minor: null };
const TENANT = "919876543210";

beforeEach(() => {
  state.events = [other, women];
  state.accounts = [];
  rpc.mockClear();
  createPaymentOrder.mockReset().mockResolvedValue({ ok: true, order: { amount_paise: 79900, order_reference: "CSC-ABC123" } });
  ensureCashfreeCheckout.mockReset().mockResolvedValue({ paymentSessionId: "session_test", cashfreeOrderId: "1" });
});

describe("WhatsApp booking", () => {
  it("lists upcoming events for plain BOOK", async () => {
    const reply = await handleWhatsAppBooking(TENANT, "BOOK");
    expect(reply).toContain("Founder Coffee");
    expect(reply).toContain("Women Entrepreneurs Networking Meet");
    expect(reply).toContain("₹799");
  });

  it("jumps straight to the featured event for a natural-language request", async () => {
    const reply = await handleWhatsAppBooking(TENANT, "BOOK", { naturalText: "I want to register for the women's networking event" });
    expect(reply).toContain("Women Entrepreneurs Networking Meet");
    expect(reply).toContain("BOOK 2 CONFIRM");
    expect(reply).toContain("Living Room, Coimbatore");
    expect(createPaymentOrder).not.toHaveBeenCalled();
  });

  it("shows the list when a natural request does not name the featured event", async () => {
    const reply = await handleWhatsAppBooking(TENANT, "BOOK", { naturalText: "please book me a seat" });
    expect(reply).toContain("Reply with the event number");
  });

  it("asks a guest for name and email instead of refusing", async () => {
    const reply = await handleWhatsAppBooking(TENANT, "BOOK 2 CONFIRM");
    expect(reply).toContain("name and email");
    expect(reply).toContain("BOOK 2 CONFIRM Priya Sharma, priya@example.com");
    expect(createPaymentOrder).not.toHaveBeenCalled();
  });

  it("creates a Cashfree order for a guest and sends the payment link", async () => {
    const reply = await handleWhatsAppBooking(TENANT, "BOOK 2 CONFIRM Priya Sharma, priya@example.com");
    expect(createPaymentOrder).toHaveBeenCalledTimes(1);
    const params = createPaymentOrder.mock.calls[0][1];
    expect(params).toMatchObject({
      eventId: "e-women", fullName: "Priya Sharma", email: "priya@example.com",
      whatsapp: "+919876543210", organization: "Guest", attendeeCount: 1, consentPaymentTerms: true, whatsappVerified: true, linkValidForMinutes: 1440,
    });
    expect(params.userId).toBeUndefined();
    expect(reply).toContain("/pay/CSC-ABC123");
    expect(reply).not.toContain("rzp.io");
    expect(ensureCashfreeCheckout).toHaveBeenCalledTimes(1);
    expect(reply).toContain("emailed to you");
  });

  it("books a member with their saved details", async () => {
    state.accounts = [{ account_id: "u1", full_name: "Asha Member", email: "asha@example.com", verified: true, phone_only: false }];
    const reply = await handleWhatsAppBooking(TENANT, "BOOK 2 CONFIRM");
    expect(createPaymentOrder.mock.calls[0][1]).toMatchObject({ fullName: "Asha Member", email: "asha@example.com", organization: "CSC Member", userId: "u1" });
    expect(reply).toContain("Reply *PASS*");
  });

  it("answers in Tanglish when asked", async () => {
    const reply = await handleWhatsAppBooking(TENANT, "BOOK 2", { lang: "tanglish" });
    expect(reply).toContain("reply pannunga");
    expect(reply).not.toMatch(/[஀-௿]/);
  });

  it("does not create a paid order for a free event", async () => {
    const reply = await handleWhatsAppBooking(TENANT, "BOOK 1 CONFIRM");
    expect(reply).toContain("free to join");
    expect(createPaymentOrder).not.toHaveBeenCalled();
  });

  it("reports order-creation errors without a payment link", async () => {
    createPaymentOrder.mockResolvedValue({ ok: false, error: "Event is full", status: 409 });
    const reply = await handleWhatsAppBooking(TENANT, "BOOK 2 CONFIRM Priya Sharma, priya@example.com");
    expect(reply).toContain("Event is full");
    expect(ensureCashfreeCheckout).not.toHaveBeenCalled();
  });

  it("looks the member up with the whole number, including the country code", async () => {
    await handleWhatsAppBooking("449876543210", "BOOK 2 CONFIRM");
    expect(rpc).toHaveBeenCalledWith("csc_accounts_for_phone", { p_phone: "449876543210" });
    await handleWhatsAppBooking("449876543210", "BOOK 2 CONFIRM Jo Smith, jo@example.com");
    expect(createPaymentOrder.mock.calls[0][1]).toMatchObject({ whatsapp: "+449876543210", organization: "Guest" });
  });

  it("does not treat an account without an email address as a member", async () => {
    state.accounts = [{ account_id: "p2", full_name: "CSC Member", email: "phone_919876543210@login.csc.internal", verified: true, phone_only: true }];
    const reply = await handleWhatsAppBooking(TENANT, "BOOK 2 CONFIRM");
    expect(createPaymentOrder).not.toHaveBeenCalled();
    expect(reply).toContain("name and email");
  });

  it("explains a missing membership politely and offers support", async () => {
    const reply = await handleWhatsAppBooking(TENANT, "BOOK 2 CONFIRM");
    expect(reply).toContain("couldn't match this WhatsApp number");
    expect(reply).toContain("/support");
    expect(reply).toContain("entry pass and receipt");
  });

  it("states the member and guest steps clearly before confirmation", async () => {
    const reply = await handleWhatsAppBooking(TENANT, "BOOK 2");
    expect(reply).toContain("CSC member");
    expect(reply).toContain("BOOK 2 CONFIRM");
    expect(reply).toContain("registered email address");
    expect(reply).not.toMatch(/[஀-௿]/);
  });

  it("invites people to the featured event above the booking list", async () => {
    const reply = await handleWhatsAppBooking(TENANT, "BOOK");
    expect(reply).toContain("Will you be joining us?");
    expect(reply).toContain("Reply with the event number");
  });
});
