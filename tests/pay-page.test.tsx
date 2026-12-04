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

const state = {
  order: null as Record<string, unknown> | null,
  event: { title: "Women Entrepreneurs Networking Meet", slug: "women-entrepreneurs-networking-meet", starts_at: "2026-12-19T10:30:00Z", venue: "Living Room", location: "Coimbatore" } as Record<string, unknown> | null,
};
const attachRazorpayOrder = vi.fn();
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
vi.mock("@/lib/payments/razorpay-orders", () => ({ attachRazorpayOrder: (...a: unknown[]) => attachRazorpayOrder(...a) }));
vi.mock("@/lib/payments/razorpay", () => ({
  isRazorpayConfigured: () => configured,
  getRazorpayKeyId: () => "rzp_test_key",
}));
vi.mock("@/components/layout/brand-logo", () => ({ BrandLogo: () => null }));

import PayPage from "../src/app/(marketing)/pay/[reference]/page";

const REF = "CSC-ORD-ABCD1234EF56";
const baseOrder = () => ({
  id: "o1", order_reference: REF, event_id: "e1", full_name: "Priya Sharma", attendee_count: 1, amount_paise: 79900,
  status: "pending", expires_at: new Date(Date.now() + 3_600_000).toISOString(), payment_gateway: "razorpay", razorpay_order_id: null,
});
const render = async (reference = REF) => renderToStaticMarkup(await PayPage({ params: Promise.resolve({ reference }) }));

beforeEach(() => {
  state.order = baseOrder();
  attachRazorpayOrder.mockReset().mockResolvedValue({ id: "order_new" });
  configured = true;
});

describe("hosted payment page", () => {
  it("rejects a malformed reference", async () => {
    await expect(render("not-a-reference")).rejects.toThrow("NEXT_NOT_FOUND");
  });

  it("rejects an unknown order or one that is not a checkout order", async () => {
    state.order = null;
    await expect(render()).rejects.toThrow("NEXT_NOT_FOUND");
    state.order = { ...baseOrder(), payment_gateway: "upi_direct" };
    await expect(render()).rejects.toThrow("NEXT_NOT_FOUND");
  });

  it("is just the payment pop-up: no page content of its own, only a button to reopen it", async () => {
    const html = await render();
    expect(attachRazorpayOrder).toHaveBeenCalledTimes(1);
    expect(html).toContain("Pay ₹799 Securely");
    // The old page content (heading, event card, bullet list) is gone; the pop-up carries the event and amount.
    expect(html).not.toContain("Complete your booking");
    expect(html).not.toContain("Hi Priya");
    expect(html).not.toContain("Event pass");
    expect(html).not.toContain("accepted");
  });

  it("never exposes the attendee's surname or contact details", async () => {
    state.order = { ...baseOrder(), email: "priya@example.com", whatsapp: "+919876543210" };
    const html = await render();
    expect(html).not.toContain("Sharma");
    expect(html).not.toContain("priya@example.com");
    expect(html).not.toContain("9876543210");
  });

  it("reuses an existing checkout order instead of creating another", async () => {
    state.order = { ...baseOrder(), razorpay_order_id: "order_existing" };
    await render();
    expect(attachRazorpayOrder).not.toHaveBeenCalled();
  });

  it("tells the person when the booking is already paid", async () => {
    state.order = { ...baseOrder(), status: "reconciled" };
    expect(await render()).toContain("Payment already received");
    expect(attachRazorpayOrder).not.toHaveBeenCalled();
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
