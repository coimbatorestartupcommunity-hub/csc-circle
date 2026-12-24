import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("server-only", () => ({}));
vi.mock("next/server", () => ({ connection: async () => undefined }));
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
  useRouter: () => ({ push: () => undefined, refresh: () => undefined }),
}));

const day = 86_400_000;
const baseEvent = () => ({
  title: "Women Entrepreneurs Networking Meet", slug: "women-entrepreneurs-networking-meet", status: "published", cancelled_at: null as string | null,
  starts_at: new Date(Date.now() + day).toISOString(), ends_at: new Date(Date.now() + day + 3 * 3_600_000).toISOString(), venue: "Living Room", location: "Coimbatore",
});
const state = { order: null as Record<string, unknown> | null, event: null as Record<string, unknown> | null };
let financeClosed = false;
const ensureCashfreeCheckout = vi.fn();
let configured = true;

vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: (table: string) => {
      const chain: Record<string, unknown> = {};
      for (const m of ["select", "eq"]) chain[m] = () => chain;
      chain.maybeSingle = async () => ({ data: table === "events" ? state.event : state.order });
      return chain;
    },
  }),
}));
vi.mock("@/lib/payments/cashfree-orders", () => ({ ensureCashfreeCheckout: (...a: unknown[]) => ensureCashfreeCheckout(...a) }));
vi.mock("@/lib/payments/cashfree", () => ({
  isCashfreeConfigured: () => configured,
  getCashfreeMode: () => "sandbox",
}));
vi.mock("@/lib/payments/event-closed", () => ({ areEventPaymentsClosed: async () => financeClosed }));
vi.mock("@/components/layout/brand-logo", () => ({ BrandLogo: () => null }));

import PayPage from "../src/app/(marketing)/pay/[reference]/page";

const REF = "CSC-ORD-ABCD1234EF56";
const baseOrder = () => ({
  id: "o1", order_reference: REF, event_id: "e1", full_name: "Priya Sharma", attendee_count: 1, amount_paise: 79900,
  email: "priya@example.com", whatsapp: "+919876543210", organization: "Bloom Labs", role: "startup_founder",
  additional_attendee_names: null, dietary_accessibility_notes: "Building a B2B payments tool, looking for a co-founder",
  status: "pending", expires_at: new Date(Date.now() + 3_600_000).toISOString(), payment_gateway: "cashfree", cashfree_order_id: null, cashfree_payment_session_id: null,
});
const render = async (reference = REF) => renderToStaticMarkup(await PayPage({ params: Promise.resolve({ reference }) }));

beforeEach(() => {
  state.order = baseOrder();
  state.event = baseEvent();
  financeClosed = false;
  ensureCashfreeCheckout.mockReset().mockResolvedValue({ paymentSessionId: "session_new", cashfreeOrderId: "123" });
  configured = true;
});

describe("hosted payment page", () => {
  it("rejects a malformed reference", async () => {
    await expect(render("not-a-reference")).rejects.toThrow("NEXT_NOT_FOUND");
  });

  it("rejects an unknown order", async () => {
    state.order = null;
    await expect(render()).rejects.toThrow("NEXT_NOT_FOUND");
  });

  it.each([
    ["the money has arrived and is being checked", () => { state.order = { ...baseOrder(), status: "needs_review" }; }, "do not pay again"],
    ["the event was cancelled", () => { state.event = { ...baseEvent(), status: "archived", cancelled_at: new Date().toISOString() }; }, "This event was cancelled"],
    ["the event is over", () => { state.event = { ...baseEvent(), starts_at: new Date(Date.now() - day).toISOString(), ends_at: new Date(Date.now() - 1000).toISOString() }; }, "can no longer be booked"],
    ["the finance of the event is closed", () => { financeClosed = true; }, "Payments for this event are closed"],
  ])("never asks for money when %s", async (_, change, message) => {
    change();
    const html = await render();
    expect(html).toContain(message);
    expect(html).not.toContain("Continue to pay");
    expect(html).not.toContain("Book again");
    expect(ensureCashfreeCheckout).not.toHaveBeenCalled();
  });

  it("shows the event facts, the person's details, the total and a Continue to pay button", async () => {
    const html = await render();
    expect(ensureCashfreeCheckout).toHaveBeenCalledTimes(1);
    expect(html).toContain("Review your booking");
    expect(html).toContain("Women Entrepreneurs Networking Meet");
    for (const label of ["Date", "Time", "Location", "Admission"]) expect(html).toContain(label);
    expect(html).toContain("Priya Sharma");
    expect(html).toContain("Bloom Labs");
    expect(html).toContain("Startup Founder");
    expect(html).toContain("Building a B2B payments tool");
    expect(html).toContain("Total payable");
    // The price line reads in plain words and never shows a raw escape such as "\u00D7".
    expect(html).toContain("1 attendee");
    expect(html).toContain("per attendee");
    expect(html).not.toMatch(/\\u00[0-9a-f]{2}/i);
    expect(html).toContain("\u20B9799");
    expect(html).toContain("Continue to pay");
  });

  it("shows the email and WhatsApp number in full", async () => {
    const html = await render();
    expect(html).toContain("priya@example.com");
    expect(html).toContain("+919876543210");
  });

  it("continues to the payment provider's own page by redirect, not a pop-up, and never mentions the old provider", async () => {
    const html = await render();
    expect(html).toContain("Continue to pay");
    expect(html).not.toContain('role="dialog"');
    expect(html).not.toContain("aria-modal");
    expect(html.toLowerCase()).not.toContain("razorpay");
  });

  it("explains what happened when the customer returns from the payment page", async () => {
    const cancelled = renderToStaticMarkup(await PayPage({ params: Promise.resolve({ reference: REF }), searchParams: Promise.resolve({ status: "cancelled" }) }));
    expect(cancelled).toContain("Payment was cancelled");
    expect(cancelled).toContain("Continue to pay");
    const processing = renderToStaticMarkup(await PayPage({ params: Promise.resolve({ reference: REF }), searchParams: Promise.resolve({ status: "processing" }) }));
    expect(processing).toContain("being confirmed");
    expect(processing).not.toContain("Continue to pay");
  });

  it("reuses an existing checkout session instead of creating another", async () => {
    state.order = { ...baseOrder(), cashfree_order_id: "123", cashfree_payment_session_id: "session_existing" };
    await render();
    expect(ensureCashfreeCheckout).not.toHaveBeenCalled();
  });

  it("tells the person when the booking is already paid", async () => {
    state.order = { ...baseOrder(), status: "reconciled" };
    expect(await render()).toContain("Payment already received");
    expect(ensureCashfreeCheckout).not.toHaveBeenCalled();
  });

  it("explains an expired link and offers a new booking", async () => {
    state.order = { ...baseOrder(), expires_at: new Date(Date.now() - 1000).toISOString() };
    const html = await render();
    expect(html).toContain("expired");
    expect(html).toContain("Book again");
  });

  it("does not open payment when checkout is not configured", async () => {
    configured = false;
    expect(await render()).toContain("briefly unavailable");
  });
});
