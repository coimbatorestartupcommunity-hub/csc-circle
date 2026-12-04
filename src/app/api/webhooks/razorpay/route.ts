import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { isWebhookSecretConfigured, verifyWebhookSignature, type RazorpayWebhookPayload } from "@/lib/payments/razorpay";
import { findOrderForPayment, settleRazorpayPayment } from "@/lib/payments/razorpay-orders";

// Razorpay retries non-2xx responses, so: 2xx = handled (or nothing to do),
// 5xx = please retry. Signature failures get 400 and are never stored.
// (Node runtime is the default; a `runtime` export is rejected by cacheComponents.)
export async function POST(request: NextRequest) {
  // Signature is computed over the exact raw body — don't parse before verifying.
  // Distinguish "not configured here" (503, Razorpay will retry) from "bad signature" (400).
  if (!isWebhookSecretConfigured()) {
    console.error("[razorpay] webhook received but RAZORPAY_WEBHOOK_SECRET is not set in this runtime");
    return NextResponse.json({ ok: false, error: "Webhook not configured" }, { status: 503 });
  }
  const raw = await request.text();
  const signature = request.headers.get("x-razorpay-signature") ?? "";
  if (!verifyWebhookSignature(raw, signature)) {
    return NextResponse.json({ ok: false, error: "Invalid signature" }, { status: 400 });
  }

  let body: RazorpayWebhookPayload;
  try {
    body = JSON.parse(raw);
  } catch {
    return NextResponse.json({ ok: false, error: "Invalid JSON" }, { status: 400 });
  }

  const eventId = request.headers.get("x-razorpay-event-id");
  if (!eventId) return NextResponse.json({ ok: false, error: "Missing event id" }, { status: 400 });

  const admin = createAdminClient();

  // Idempotency: store first; a duplicate event id means we've seen it.
  const { error: insertError } = await admin
    .from("razorpay_webhook_events" as never)
    .insert({ event_id: eventId, event_type: body.event, payload: body } as never);
  if (insertError) {
    if (insertError.code === "23505") {
      const { data: prior } = await admin
        .from("razorpay_webhook_events" as never)
        .select("processed")
        .eq("event_id" as never, eventId as never)
        .maybeSingle();
      // Already processed -> ack. Seen but unprocessed (earlier attempt failed) -> fall through and retry.
      if ((prior as { processed?: boolean } | null)?.processed) {
        return NextResponse.json({ ok: true, duplicate: true });
      }
    } else {
      console.error("[razorpay] webhook store failed:", insertError.message);
      return NextResponse.json({ ok: false }, { status: 500 });
    }
  }

  const markDone = (error?: string) =>
    admin
      .from("razorpay_webhook_events" as never)
      .update({ processed: !error, processed_at: new Date().toISOString(), error_message: error ?? null } as never)
      .eq("event_id" as never, eventId as never);

  // Only successful-payment events move money into registrations.
  const payment = body.payload.payment?.entity;
  const link = body.payload.payment_link?.entity;
  const handled = ["payment.captured", "order.paid", "payment_link.paid"].includes(body.event);
  if (!handled || !payment) {
    await markDone();
    return NextResponse.json({ ok: true, ignored: body.event });
  }

  const order = await findOrderForPayment(admin, {
    razorpayOrderId: payment.order_id ?? body.payload.order?.entity.id,
    paymentLinkId: link?.id,
    referenceId: link?.reference_id,
  });
  if (!order) {
    // Not one of ours (e.g. the ₹1 dashboard test orders). Ack so Razorpay stops retrying.
    await markDone("no matching CSC order");
    return NextResponse.json({ ok: true, unmatched: true });
  }

  const result = await settleRazorpayPayment(admin, order, payment.id, "webhook");
  if (!result.ok) {
    await markDone(result.error);
    console.error("[razorpay] webhook settle failed:", order.order_reference, result.error);
    // Retryable (e.g. API blip) -> 500 so Razorpay retries. Otherwise ack; it's flagged in the inbox for a human.
    return NextResponse.json({ ok: false, error: result.error }, { status: result.retryable ? 500 : 200 });
  }

  await markDone();
  return NextResponse.json({ ok: true });
}
