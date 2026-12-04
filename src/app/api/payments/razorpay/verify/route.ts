import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { isSafeOrigin } from "@/lib/auth/http";
import { createAdminClient } from "@/lib/supabase/admin";
import { clientIp, distributedRateLimit } from "@/lib/rate-limit";
import { verifyPaymentSignature } from "@/lib/payments/razorpay";
import { findOrderForPayment, settleRazorpayPayment } from "@/lib/payments/razorpay-orders";

const schema = z.object({
  razorpay_order_id: z.string().min(8).max(64),
  razorpay_payment_id: z.string().min(8).max(64),
  razorpay_signature: z.string().min(32).max(128),
});

const NO_STORE = { "Cache-Control": "no-store" };

/**
 * Called by the browser after Razorpay Checkout succeeds. The HMAC signature
 * proves the payment belongs to our Razorpay order; settlement then re-fetches
 * the payment from Razorpay, so a forged body can't confirm anything. The
 * webhook is the safety net if the user closes the tab before this runs.
 */
export async function POST(request: NextRequest) {
  if (!isSafeOrigin(request)) {
    return NextResponse.json({ ok: false, error: "Invalid request origin." }, { status: 403 });
  }

  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ ok: false, error: "Invalid payment response." }, { status: 422 });
  }

  const admin = createAdminClient();
  const limited = await distributedRateLimit(admin, "razorpay-verify-ip", clientIp(request), 20, 300_000);
  if (!limited.allowed) {
    return NextResponse.json(
      { ok: false, error: "Too many attempts. Please wait a moment." },
      { status: 429, headers: { ...NO_STORE, "Retry-After": String(limited.retryAfter || 60) } }
    );
  }

  if (!verifyPaymentSignature(parsed.data)) {
    return NextResponse.json({ ok: false, error: "Payment signature could not be verified." }, { status: 400, headers: NO_STORE });
  }

  const order = await findOrderForPayment(admin, { razorpayOrderId: parsed.data.razorpay_order_id });
  if (!order) {
    return NextResponse.json({ ok: false, error: "Order not found." }, { status: 404, headers: NO_STORE });
  }

  const result = await settleRazorpayPayment(admin, order, parsed.data.razorpay_payment_id, "checkout_verify");
  if (!result.ok) {
    console.error("[razorpay] verify settle failed:", order.order_reference, result.error);
    // Payment may still be settled by the webhook; tell the user it's processing, not failed.
    return NextResponse.json(
      { ok: false, pending: result.retryable, error: result.retryable ? "Payment received — confirming. You'll get your pass shortly." : "We received your payment but need to confirm it manually. Our team will contact you." },
      { status: result.retryable ? 202 : 409, headers: NO_STORE }
    );
  }

  return NextResponse.json({ ok: true, orderReference: order.order_reference }, { headers: NO_STORE });
}
