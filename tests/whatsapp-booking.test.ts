import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const FUTURE = new Date(Date.now() + 10 * 24 * 60 * 60 * 1000).toISOString();
const state = {
  events: [] as Array<Record<string, unknown>>,
  claims: [] as Array<Record<string, unknown>>,
};
const createPaymentOrder = vi.fn();
const attachRazorpayPaymentLink = vi.fn();

vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: (table: string) => {
      const chain: Record<string, unknown> = {};
      const result = () => ({ data: table === "events" ? state.events : state.claims });
      for (const m of ["select", "eq", "gte", "order", "limit", "ilike"]) chain[m] = () => chain;
      chain.then = (resolve: (v: unknown) => unknown) => resolve(result());
      return chain;
    },
  }),
}));
vi.mock("@/lib/payments/orders", () => ({ createPaymentOrder: (...a: unknown[]) => createPaymentOrder(...a) }));
vi.mock("@/lib/payments/razorpay-orders", () => ({ attachRazorpayPaymentLink: (...a: unknown[]) => attachRazorpayPaymentLink(...a) }));
vi.mock("@/lib/payments/razorpay", () => ({
  isRazorpayConfigured: () => true,
  formatINR: (paise: number) => `₹${paise / 100}`,
}));

import { handleWhatsAppBooking } from "../src/lib/services/whatsapp-booking";

const women = { id: "e-women", title: "Women Entrepreneurs Networking Meet", slug: "women-entrepreneurs-networking-meet", starts_at: FUTURE, venue: "Living Room, Coimbatore", location: null, admission: "paid", price_minor: 79900 };
const other = { id: "e-other", title: "Founder Coffee", slug: "founder-coffee", starts_at: FUTURE, venue: null, location: "Coimbatore", admission: "free", price_minor: null };
const TENANT = "919876543210";

beforeEach(() => {
  state.events = [other, women];
  state.claims = [];
  createPaymentOrder.mockReset().mockResolvedValue({ ok: true, order: { amount_paise: 79900, order_reference: "CSC-ABC123" } });
  attachRazorpayPaymentLink.mockReset().mockResolvedValue({ short_url: "https://rzp.io/i/test" });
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
    expect(reply).toContain("Reply *BOOK <number>*");
  });

  it("asks a guest for name and email instead of refusing", async () => {
    const reply = await handleWhatsAppBooking(TENANT, "BOOK 2 CONFIRM");
    expect(reply).toContain("name and email");
    expect(reply).toContain("BOOK 2 CONFIRM Priya Sharma, priya@example.com");
    expect(createPaymentOrder).not.toHaveBeenCalled();
  });

  it("creates a Razorpay order for a guest and sends the payment link", async () => {
    const reply = await handleWhatsAppBooking(TENANT, "BOOK 2 CONFIRM Priya Sharma, priya@example.com");
    expect(createPaymentOrder).toHaveBeenCalledTimes(1);
    const params = createPaymentOrder.mock.calls[0][1];
    expect(params).toMatchObject({
      eventId: "e-women", fullName: "Priya Sharma", email: "priya@example.com",
      whatsapp: "+919876543210", organization: "Guest", gateway: "razorpay", attendeeCount: 1, consentPaymentTerms: true,
    });
    expect(params.userId).toBeUndefined();
    expect(reply).toContain("https://rzp.io/i/test");
    expect(reply).toContain("emailed to you");
  });

  it("books a member with their saved details", async () => {
    state.claims = [{ user_id: "u1", full_name: "Asha Member", linked_account_email: "asha@example.com" }];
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
    expect(attachRazorpayPaymentLink).not.toHaveBeenCalled();
  });
});
