import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/database.types";
import {
  createPaymentLink,
  createRazorpayOrder,
  fetchPayment,
  type RazorpayPayment,
} from "./razorpay";
import { fulfillConfirmedPayment } from "./reconciler";

type OrderRow = Database["public"]["Tables"]["event_payment_orders"]["Row"];

// The razorpay_* columns come from migration 20261204170000. Until
// database.types.ts is regenerated after that migration is applied, updates to
// them need a cast. Remove the cast after `supabase gen types`.
type LooseUpdate = Record<string, unknown>;

async function updateOrder(admin: SupabaseClient<Database>, id: string, patch: LooseUpdate) {
  const { error } = await admin
    .from("event_payment_orders")
    .update({ ...patch, updated_at: new Date().toISOString() } as never)
    .eq("id", id);
  if (error) throw new Error(`Order update failed: ${error.message}`);
}

/** Create the Razorpay order for web checkout and bind it to our order. */
export async function attachRazorpayOrder(admin: SupabaseClient<Database>, order: OrderRow) {
  const rzp = await createRazorpayOrder({
    amount: Number(order.amount_paise),
    currency: "INR",
    receipt: order.order_reference,
    notes: { order_reference: order.order_reference, event_id: order.event_id },
  });
  await updateOrder(admin, order.id, { payment_gateway: "razorpay", razorpay_order_id: rzp.id });
  return rzp;
}

/** Create a Razorpay payment link (used for WhatsApp) and bind it to our order. */
export async function attachRazorpayPaymentLink(
  admin: SupabaseClient<Database>,
  order: OrderRow,
  opts: { description: string; callbackUrl: string }
) {
  const digits = order.whatsapp.replace(/[^\d+]/g, "");
  const contact = digits.startsWith("+") ? digits : digits.length === 10 ? `+91${digits}` : `+${digits}`;
  const expireBy = Math.floor(new Date(order.expires_at).getTime() / 1000);

  const link = await createPaymentLink({
    amount: Number(order.amount_paise),
    currency: "INR",
    description: opts.description.slice(0, 2000),
    customer: { name: order.full_name, email: order.email, contact },
    // CSC sends the link itself over WhatsApp; don't also have Razorpay SMS/email it.
    notify: { sms: false, email: false },
    callback_url: opts.callbackUrl,
    callback_method: "get",
    expire_by: expireBy,
    reference_id: order.order_reference,
    notes: { order_reference: order.order_reference, event_id: order.event_id },
  });
  await updateOrder(admin, order.id, {
    payment_gateway: "razorpay",
    razorpay_payment_link_id: link.id,
    razorpay_payment_link_url: link.short_url,
  });
  return link;
}

/** Find our order for a Razorpay payment (checkout order id, link id, or reference). */
export async function findOrderForPayment(
  admin: SupabaseClient<Database>,
  ref: { razorpayOrderId?: string | null; paymentLinkId?: string | null; referenceId?: string | null }
): Promise<OrderRow | null> {
  const lookups: Array<[string, string]> = [];
  if (ref.razorpayOrderId) lookups.push(["razorpay_order_id", ref.razorpayOrderId]);
  if (ref.paymentLinkId) lookups.push(["razorpay_payment_link_id", ref.paymentLinkId]);
  if (ref.referenceId) lookups.push(["order_reference", ref.referenceId]);

  for (const [column, value] of lookups) {
    const { data } = await admin
      .from("event_payment_orders")
      .select("*")
      .eq(column as never, value as never)
      .maybeSingle();
    if (data) return data as OrderRow;
  }
  return null;
}

export type SettleResult =
  | { ok: true; alreadyFulfilled?: boolean }
  | { ok: false; error: string; retryable: boolean };

/**
 * Settle a Razorpay payment. Never trusts the caller's payload: the payment is
 * re-fetched from Razorpay and must be captured, in INR, for exactly the order
 * amount, and belong to this order. It is then recorded as payment evidence and
 * fulfilled through the same RPC as UPI (registration, passes, emails).
 */
export async function settleRazorpayPayment(
  admin: SupabaseClient<Database>,
  order: OrderRow,
  paymentId: string,
  source: "webhook" | "checkout_verify"
): Promise<SettleResult> {
  let payment: RazorpayPayment;
  try {
    payment = await fetchPayment(paymentId);
  } catch (err) {
    return { ok: false, error: `Could not fetch payment: ${err instanceof Error ? err.message : err}`, retryable: true };
  }

  if (payment.status !== "captured") {
    // authorized-but-not-captured is not money received; Razorpay will send payment.captured.
    return { ok: false, error: `Payment not captured (status: ${payment.status})`, retryable: payment.status === "authorized" };
  }
  if (payment.currency !== "INR" || Number(payment.amount) !== Number(order.amount_paise)) {
    return { ok: false, error: `Amount mismatch: paid ${payment.amount} ${payment.currency}, expected ${order.amount_paise} INR`, retryable: false };
  }
  const o = order as OrderRow & { razorpay_order_id?: string | null };
  if (o.razorpay_order_id && payment.order_id && payment.order_id !== o.razorpay_order_id) {
    return { ok: false, error: "Payment belongs to a different Razorpay order", retryable: false };
  }

  // Record evidence. utr is UNIQUE, so a replay finds the same row.
  const evidenceRow = {
    bank: "OTHER" as const,
    direction: "CREDIT" as const,
    currency: "INR",
    amount_paise: Number(payment.amount),
    // The RPC requires the suffix to match the order's; Razorpay settles to the
    // account linked in the Razorpay dashboard, not a suffix we can observe.
    receiving_account_suffix: order.expected_account_suffix,
    utr: payment.id,
    transaction_time: new Date(payment.created_at * 1000).toISOString(),
    // Must contain the order reference for the RPC's attribution check.
    transaction_info_raw: `RAZORPAY ${payment.method} ${payment.id} ${order.order_reference}`,
    payer_name: null,
    sender_email: "razorpay.com",
    message_id: `razorpay:${payment.id}`,
    subject: `Razorpay payment ${payment.id}`,
    auth_status: "authenticated" as const,
    auth_details: { source: `razorpay_${source}`, verified: "signature+api_refetch", method: payment.method },
  };

  let evidenceId: string | undefined;
  const ins = await admin.from("event_payment_evidence").insert(evidenceRow).select("id").single();
  if (ins.data) {
    evidenceId = ins.data.id;
  } else {
    const { data: existing } = await admin
      .from("event_payment_evidence")
      .select("id")
      .eq("utr", payment.id)
      .maybeSingle();
    evidenceId = existing?.id;
  }
  if (!evidenceId) {
    return { ok: false, error: `Could not record payment evidence: ${ins.error?.message ?? "unknown"}`, retryable: true };
  }

  const { data: evidence } = await admin
    .from("event_payment_evidence")
    .select("*")
    .eq("id", evidenceId)
    .single();
  if (!evidence) return { ok: false, error: "Evidence row missing after insert", retryable: true };

  const result = await fulfillConfirmedPayment(
    admin,
    order,
    evidence,
    "automated_worker",
    `Razorpay ${payment.method} payment ${payment.id}, ₹${Number(payment.amount) / 100} (${source})`
  );
  if (!result.ok) {
    // Money was captured but fulfillment failed (e.g. event full / expired). Needs a human.
    return { ok: false, error: result.error ?? "Fulfillment failed", retryable: false };
  }

  await updateOrder(admin, order.id, {
    razorpay_payment_id: payment.id,
    razorpay_payment_method: payment.method,
    razorpay_captured_at: new Date().toISOString(),
  }).catch((e) => console.warn("[razorpay] post-fulfillment order annotate failed:", e));

  return { ok: true };
}
