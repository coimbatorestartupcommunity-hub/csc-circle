import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({}) }));
vi.mock("@/lib/rate-limit", () => ({
  clientIp: () => "203.0.113.9",
  distributedRateLimit: async () => ({ allowed: true, retryAfter: 0 }),
}));

const verifyPaymentSignature = vi.fn();
vi.mock("@/lib/payments/razorpay", () => ({ verifyPaymentSignature: (...a: unknown[]) => verifyPaymentSignature(...a) }));
const findOrderForPayment = vi.fn();
const settleRazorpayPayment = vi.fn();
vi.mock("@/lib/payments/razorpay-orders", () => ({
  findOrderForPayment: (...a: unknown[]) => findOrderForPayment(...a),
  settleRazorpayPayment: (...a: unknown[]) => settleRazorpayPayment(...a),
}));

import { NextRequest } from "next/server";
import { POST } from "../src/app/api/payments/razorpay/callback/route";

const REF = "CSC-ORD-ABCD1234EF56";
const good = { razorpay_order_id: "order_Abc12345", razorpay_payment_id: "pay_Abc12345", razorpay_signature: "a".repeat(64) };

function call(fields: Record<string, string>, ref: string | null = REF) {
  const body = new URLSearchParams(fields);
  const url = `https://csc.example/api/payments/razorpay/callback${ref ? `?ref=${ref}` : ""}`;
  return POST(new NextRequest(url, { method: "POST", body, headers: { "content-type": "application/x-www-form-urlencoded", origin: "https://api.razorpay.com" } }));
}
const location = (res: Response) => new URL(res.headers.get("location") ?? "").pathname + new URL(res.headers.get("location") ?? "").search;

beforeEach(() => {
  verifyPaymentSignature.mockReset().mockReturnValue(true);
  findOrderForPayment.mockReset().mockResolvedValue({ order_reference: REF });
  settleRazorpayPayment.mockReset().mockResolvedValue({ ok: true });
});

describe("Razorpay hosted-page callback", () => {
  it("settles a verified payment and sends the customer back to the pay page as paid", async () => {
    const res = await call(good);
    expect(res.status).toBe(303);
    expect(location(res)).toBe(`/pay/${REF}?status=paid`);
    expect(settleRazorpayPayment).toHaveBeenCalledWith(expect.anything(), { order_reference: REF }, "pay_Abc12345", "checkout_verify");
  });

  it("never settles when the signature does not verify", async () => {
    verifyPaymentSignature.mockReturnValue(false);
    const res = await call(good);
    expect(location(res)).toBe(`/pay/${REF}?status=unverified`);
    expect(settleRazorpayPayment).not.toHaveBeenCalled();
  });

  it("treats a callback without a signature as a failed or abandoned attempt", async () => {
    const res = await call({ "error[code]": "BAD_REQUEST_ERROR", "error[description]": "Payment failed" });
    expect(location(res)).toBe(`/pay/${REF}?status=failed`);
    expect(verifyPaymentSignature).not.toHaveBeenCalled();
  });

  it("refuses a payment that belongs to a different order than the link", async () => {
    findOrderForPayment.mockResolvedValue({ order_reference: "CSC-ORD-ZZZZ9999ZZZZ" });
    const res = await call(good);
    expect(location(res)).toBe(`/pay/${REF}?status=unverified`);
    expect(settleRazorpayPayment).not.toHaveBeenCalled();
  });

  it("shows a retryable settlement failure as still confirming, not as failed", async () => {
    settleRazorpayPayment.mockResolvedValue({ ok: false, retryable: true, error: "timeout" });
    expect(location(await call(good))).toBe(`/pay/${REF}?status=processing`);
    settleRazorpayPayment.mockResolvedValue({ ok: false, retryable: false, error: "amount mismatch" });
    expect(location(await call(good))).toBe(`/pay/${REF}?status=review`);
  });

  it("ignores malformed ids and a bad reference, falling back to the events page", async () => {
    const res = await call({ ...good, razorpay_payment_id: "pay_;DROP" }, "not-a-reference");
    expect(location(res)).toBe("/events");
    expect(settleRazorpayPayment).not.toHaveBeenCalled();
  });
});
