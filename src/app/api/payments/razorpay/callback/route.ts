import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { clientIp, distributedRateLimit } from "@/lib/rate-limit";
import { verifyPaymentSignature } from "@/lib/payments/razorpay";
import { findOrderForPayment, settleRazorpayPayment } from "@/lib/payments/razorpay-orders";

const REFERENCE = /^CSC-ORD-[0-9A-Z]{8,32}$/;
const ID = /^[A-Za-z0-9_]{8,64}$/;
const SIGNATURE = /^[a-f0-9]{32,128}$/i;

/** Always send the customer back to our own page, whatever happened. */
function back(request: NextRequest, reference: string | null, status: string) {
  const path = reference && REFERENCE.test(reference) ? `/pay/${reference}?status=${status}` : "/events";
  return NextResponse.redirect(new URL(path, request.url), { status: 303, headers: { "Cache-Control": "no-store" } });
}

/**
 * Razorpay's hosted payment page sends the customer here (a POST from api.razorpay.com) once the payment
 * attempt ends. There is no browser session to trust, so the HMAC signature is what proves the payment
 * belongs to our Razorpay order; settlement then re-fetches the payment from Razorpay and checks that it was
 * captured for the exact amount. The webhook remains the safety net if the customer never returns.
 */
export async function POST(request: NextRequest) {
  const reference = request.nextUrl.searchParams.get("ref");
  const form = await request.formData().catch(() => null);
  const field = (name: string) => {
    const value = form?.get(name);
    return typeof value === "string" ? value.trim() : "";
  };

  const orderId = field("razorpay_order_id");
  const paymentId = field("razorpay_payment_id");
  const signature = field("razorpay_signature");

  // A failed or abandoned attempt comes back with error fields and no signature.
  if (!paymentId || !signature) return back(request, reference, "failed");
  if (!ID.test(orderId) || !ID.test(paymentId) || !SIGNATURE.test(signature)) return back(request, reference, "unverified");

  const admin = createAdminClient();
  const limited = await distributedRateLimit(admin, "razorpay-callback-ip", clientIp(request), 30, 300_000);
  if (!limited.allowed) return back(request, reference, "processing");

  if (!verifyPaymentSignature({ razorpay_order_id: orderId, razorpay_payment_id: paymentId, razorpay_signature: signature })) {
    return back(request, reference, "unverified");
  }

  const order = await findOrderForPayment(admin, { razorpayOrderId: orderId });
  if (!order || (reference && order.order_reference !== reference)) return back(request, reference, "unverified");

  const result = await settleRazorpayPayment(admin, order, paymentId, "checkout_verify");
  if (!result.ok) {
    console.error("[razorpay] callback settle failed:", order.order_reference, result.error);
    // The webhook can still settle it, so a retryable failure is shown as "confirming", not "failed".
    return back(request, order.order_reference, result.retryable ? "processing" : "review");
  }
  return back(request, order.order_reference, "paid");
}
