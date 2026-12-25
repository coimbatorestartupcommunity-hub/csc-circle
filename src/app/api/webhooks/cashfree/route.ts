import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Json } from "@/lib/supabase/database.types";
import { isWebhookSecretConfigured, verifyWebhookSignature, type CashfreeWebhookPayload } from "@/lib/payments/cashfree";
import { findOrderForPayment, settleCashfreePayment } from "@/lib/payments/cashfree-orders";

// Cashfree retries non-2xx responses, so: 2xx = handled (or nothing to do), 5xx = please retry.
// Signature failures get 400 and are never stored.
export async function POST(request: NextRequest) {
  // The signature is computed over the exact raw body, so it is read as text and verified before parsing.
  // "Not configured here" (503, Cashfree will retry) is kept apart from "bad signature" (400).
  if (!isWebhookSecretConfigured()) {
    console.error("[cashfree] webhook received but CASHFREE_SECRET_KEY is not set in this runtime");
    return NextResponse.json({ ok: false, error: "Webhook not configured" }, { status: 503 });
  }
  const raw = await request.text();
  const signature = request.headers.get("x-webhook-signature") ?? "";
  const timestamp = request.headers.get("x-webhook-timestamp") ?? "";
  if (!verifyWebhookSignature(raw, timestamp, signature)) {
    return NextResponse.json({ ok: false, error: "Invalid signature" }, { status: 400 });
  }

  let body: CashfreeWebhookPayload;
  try {
    body = JSON.parse(raw);
  } catch {
    return NextResponse.json({ ok: false, error: "Invalid JSON" }, { status: 400 });
  }

  const eventType = body.type ?? "UNKNOWN";
  // A retry of the same notification carries the same body, so the body hash is the idempotency key.
  const eventId = request.headers.get("x-idempotency-key") || crypto.createHash("sha256").update(raw).digest("hex");

  const admin = createAdminClient();

  // Idempotency: store first; a duplicate event id means we have seen it.
  const { error: insertError } = await admin
    .from("cashfree_webhook_events")
    .insert({ event_id: eventId, event_type: eventType, payload: body as Json });
  if (insertError) {
    if (insertError.code === "23505") {
      const { data: prior } = await admin
        .from("cashfree_webhook_events")
        .select("processed")
        .eq("event_id", eventId)
        .maybeSingle();
      // Already processed -> ack. Seen but unprocessed (an earlier attempt failed) -> fall through and retry.
      if (prior?.processed) {
        return NextResponse.json({ ok: true, duplicate: true });
      }
    } else {
      console.error("[cashfree] webhook store failed:", insertError.message);
      return NextResponse.json({ ok: false }, { status: 500 });
    }
  }

  const markDone = (error?: string) =>
    admin
      .from("cashfree_webhook_events")
      .update({ processed: !error, processed_at: new Date().toISOString(), error_message: error ?? null })
      .eq("event_id", eventId);

  // Only a successful-payment event moves money into registrations. Cashfree's setup test ping and
  // failed / dropped attempts are acknowledged and ignored.
  const orderId = body.data?.order?.order_id;
  if (eventType !== "PAYMENT_SUCCESS_WEBHOOK" || !orderId) {
    await markDone();
    return NextResponse.json({ ok: true, ignored: eventType });
  }

  let order;
  try {
    order = await findOrderForPayment(admin, orderId);
  } catch (error) {
    // Not the same as an unknown order: Cashfree is asked to report this payment again.
    console.error("[cashfree] webhook:", orderId, error instanceof Error ? error.message : error);
    return NextResponse.json({ ok: false }, { status: 503 });
  }
  if (!order) {
    // Not one of ours (for example the admin self-test orders). Ack so Cashfree stops retrying.
    await markDone("no matching CSC order");
    return NextResponse.json({ ok: true, unmatched: true });
  }

  const result = await settleCashfreePayment(admin, order, "webhook");
  if (!result.ok) {
    await markDone(result.error);
    console.error("[cashfree] webhook settle failed:", order.order_reference, result.error);
    // Retryable (a short outage, or the order is not PAID yet): 500, so Cashfree reports it again. Otherwise it is
    // acknowledged; when the money arrived without a ticket, the organisers have been told and the payments page shows why.
    return NextResponse.json({ ok: false, error: result.error }, { status: result.retryable ? 500 : 200 });
  }

  await markDone();
  return NextResponse.json({ ok: true });
}
