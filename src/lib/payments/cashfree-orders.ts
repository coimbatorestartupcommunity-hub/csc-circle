import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/database.types";
import { siteConfig } from "@/lib/content/site";
import {
  CashfreeApiError,
  cashfreeCustomerId,
  createCashfreeOrder,
  fetchCashfreeOrder,
  fetchCashfreePayments,
  rupeesToPaise,
  type CashfreeOrder,
  type CashfreePayment,
} from "./cashfree";
import { fulfillConfirmedPayment } from "./reconciler";

type OrderRow = Database["public"]["Tables"]["event_payment_orders"]["Row"];

// The cashfree_* columns come from migration 20261205140000. Until database.types.ts is regenerated,
// reads and updates of them go through loose types.
type LooseUpdate = Record<string, unknown>;
type CashfreeColumns = {
  cashfree_order_id?: string | null;
  cashfree_payment_session_id?: string | null;
};

async function updateOrder(admin: SupabaseClient<Database>, id: string, patch: LooseUpdate) {
  const { error } = await admin
    .from("event_payment_orders")
    .update({ ...patch, updated_at: new Date().toISOString() } as never)
    .eq("id", id);
  if (error) throw new Error(`Order update failed: ${error.message}`);
}

export interface CashfreeCheckoutSession {
  paymentSessionId: string;
  cashfreeOrderId: string;
}

/**
 * Returns the Cashfree checkout session for one of our orders, creating the Cashfree order the first
 * time. Resumed orders reuse the stored session, and an order Cashfree already knows is read back
 * instead of being created twice.
 */
export async function ensureCashfreeCheckout(
  admin: SupabaseClient<Database>,
  order: OrderRow,
): Promise<CashfreeCheckoutSession> {
  const stored = order as OrderRow & CashfreeColumns;
  if (stored.cashfree_payment_session_id && stored.cashfree_order_id) {
    return { paymentSessionId: stored.cashfree_payment_session_id, cashfreeOrderId: stored.cashfree_order_id };
  }

  let cf: CashfreeOrder;
  try {
    cf = await createCashfreeOrder({
      orderId: order.order_reference,
      amountPaise: Number(order.amount_paise),
      customer: {
        id: cashfreeCustomerId(order.email || order.whatsapp || order.order_reference),
        name: order.full_name,
        email: order.email,
        phone: order.whatsapp,
      },
      returnUrl: `${siteConfig.url}/api/payments/cashfree/callback?ref=${order.order_reference}`,
      notifyUrl: `${siteConfig.url}/api/webhooks/cashfree`,
      expiresAt: new Date(order.expires_at),
      tags: { order_reference: order.order_reference, event_id: order.event_id },
    });
  } catch (err) {
    // The order exists at Cashfree already (an earlier attempt saved nothing locally): read it back.
    if (err instanceof CashfreeApiError && (err.code === "order_already_exists" || err.statusCode === 409)) {
      cf = await fetchCashfreeOrder(order.order_reference);
    } else {
      throw err;
    }
  }

  await updateOrder(admin, order.id, {
    payment_gateway: "cashfree",
    cashfree_order_id: String(cf.cf_order_id),
    cashfree_payment_session_id: cf.payment_session_id,
  });
  return { paymentSessionId: cf.payment_session_id, cashfreeOrderId: String(cf.cf_order_id) };
}

/** Find our order for a Cashfree order (we use our order reference as Cashfree's order id). */
export async function findOrderForPayment(
  admin: SupabaseClient<Database>,
  ref: { orderReference?: string | null; cashfreeOrderId?: string | null },
): Promise<OrderRow | null> {
  const lookups: Array<[string, string]> = [];
  if (ref.orderReference) lookups.push(["order_reference", ref.orderReference]);
  if (ref.cashfreeOrderId) lookups.push(["cashfree_order_id", ref.cashfreeOrderId]);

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
  | { ok: false; error: string; retryable: boolean; state: "not_paid" | "pending" | "error" };

/**
 * Settle a Cashfree payment. Never trusts the caller: the order and its payments are re-read from
 * Cashfree, and the order must be PAID, with a successful payment in INR for at least the exact
 * order amount. It is then recorded as payment evidence and fulfilled through the same RPC as UPI
 * (registration, passes, emails).
 */
export async function settleCashfreePayment(
  admin: SupabaseClient<Database>,
  order: OrderRow,
  source: "webhook" | "return" | "recheck",
): Promise<SettleResult> {
  let cfOrder: CashfreeOrder;
  let payments: CashfreePayment[];
  try {
    [cfOrder, payments] = await Promise.all([
      fetchCashfreeOrder(order.order_reference),
      fetchCashfreePayments(order.order_reference),
    ]);
  } catch (err) {
    // Cashfree does not know this order at all: nothing was ever paid.
    if (err instanceof CashfreeApiError && err.statusCode === 404) {
      return { ok: false, error: "Cashfree has no such order", retryable: false, state: "not_paid" };
    }
    return {
      ok: false,
      error: `Could not fetch payment: ${err instanceof Error ? err.message : err}`,
      retryable: true,
      state: "error",
    };
  }

  if (cfOrder.order_id !== order.order_reference) {
    return { ok: false, error: "Payment belongs to a different order", retryable: false, state: "error" };
  }

  const success = payments.find((p) => p.payment_status === "SUCCESS");
  if (!success) {
    const pending = payments.some((p) => p.payment_status === "PENDING");
    return {
      ok: false,
      error: pending ? "Payment is still pending" : "Payment was not completed",
      retryable: pending,
      state: pending ? "pending" : "not_paid",
    };
  }
  // Cashfree's own rule: an order counts as paid only when its status is PAID.
  if (cfOrder.order_status !== "PAID") {
    return { ok: false, error: `Order is not PAID yet (status: ${cfOrder.order_status})`, retryable: true, state: "pending" };
  }

  const expectedPaise = Number(order.amount_paise);
  const orderPaise = rupeesToPaise(Number(cfOrder.order_amount));
  const paidPaise = rupeesToPaise(Number(success.payment_amount));
  if (
    cfOrder.order_currency !== "INR" ||
    success.payment_currency !== "INR" ||
    orderPaise !== expectedPaise ||
    paidPaise < expectedPaise
  ) {
    return {
      ok: false,
      error: `Amount mismatch: paid ${success.payment_amount} ${success.payment_currency}, expected ${expectedPaise / 100} INR`,
      retryable: false,
      state: "error",
    };
  }

  const paymentId = String(success.cf_payment_id);
  const method = success.payment_group ?? "online";
  const completedAt = success.payment_completion_time || success.payment_time;

  // Record evidence. utr is UNIQUE, so a replay finds the same row.
  const evidenceRow = {
    bank: "OTHER" as const,
    direction: "CREDIT" as const,
    currency: "INR",
    amount_paise: paidPaise,
    // The RPC requires the suffix to match the order's; Cashfree settles to the account linked in
    // the Cashfree dashboard, not a suffix we can observe.
    receiving_account_suffix: order.expected_account_suffix,
    utr: `CF${paymentId}`,
    transaction_time: completedAt ? new Date(completedAt).toISOString() : new Date().toISOString(),
    // Must contain the order reference for the RPC's attribution check.
    transaction_info_raw: `CASHFREE ${method} CF${paymentId} ${success.bank_reference ?? ""} ${order.order_reference}`.replace(/\s+/g, " "),
    payer_name: null,
    sender_email: "cashfree.com",
    message_id: `cashfree:${paymentId}`,
    subject: `Cashfree payment ${paymentId}`,
    auth_status: "authenticated" as const,
    auth_details: { source: `cashfree_${source}`, verified: "api_refetch", method },
  };

  let evidenceId: string | undefined;
  const ins = await admin.from("event_payment_evidence").insert(evidenceRow).select("id").single();
  if (ins.data) {
    evidenceId = ins.data.id;
  } else {
    const { data: existing } = await admin
      .from("event_payment_evidence")
      .select("id")
      .eq("utr", evidenceRow.utr)
      .maybeSingle();
    evidenceId = existing?.id;
  }
  if (!evidenceId) {
    return { ok: false, error: `Could not record payment evidence: ${ins.error?.message ?? "unknown"}`, retryable: true, state: "error" };
  }

  const { data: evidence } = await admin.from("event_payment_evidence").select("*").eq("id", evidenceId).single();
  if (!evidence) return { ok: false, error: "Evidence row missing after insert", retryable: true, state: "error" };

  // Record the payment on the order first: the receipt and invoice emailed during fulfilment read it.
  // Replays write the same values, and the unique index keeps one payment from binding to two orders.
  await updateOrder(admin, order.id, {
    cashfree_payment_id: paymentId,
    cashfree_payment_method: method,
    cashfree_captured_at: completedAt ? new Date(completedAt).toISOString() : new Date().toISOString(),
  }).catch((e) => console.warn("[cashfree] could not record payment on the order:", e));

  const result = await fulfillConfirmedPayment(
    admin,
    order,
    evidence,
    "automated_worker",
    `Cashfree ${method} payment CF${paymentId}, ₹${paidPaise / 100} (${source})`,
  );
  if (!result.ok) {
    // Money was captured but fulfillment failed (e.g. event full / expired). Needs a human.
    return { ok: false, error: result.error ?? "Fulfillment failed", retryable: false, state: "error" };
  }

  return { ok: true };
}

export interface CashfreeRecheckSummary {
  ok: boolean;
  ordersChecked: number;
  ordersMatched: number;
  errors: string[];
}

const RECHECK_DAYS = 7;
const RECHECK_LIMIT = 100;

/**
 * Safety net for a payment whose notification never reached us: asks Cashfree about every recent order
 * that is still open and confirms the ones that were paid. Settling twice is harmless.
 */
export async function recheckOpenCashfreeOrders(admin: SupabaseClient<Database>): Promise<CashfreeRecheckSummary> {
  const startedAt = new Date().toISOString();
  const { data, error } = await admin
    .from("event_payment_orders")
    .select("*")
    .eq("payment_gateway" as never, "cashfree" as never)
    .not("status", "in", "(verified,reconciled)")
    .gte("created_at", new Date(Date.now() - RECHECK_DAYS * 86_400_000).toISOString())
    .order("created_at", { ascending: false })
    .limit(RECHECK_LIMIT);

  const errors: string[] = error ? [`Could not read open orders: ${error.message}`] : [];
  let ordersMatched = 0;
  for (const order of (data ?? []) as OrderRow[]) {
    const result = await settleCashfreePayment(admin, order, "recheck");
    if (result.ok) ordersMatched += 1;
    else if (result.state === "error") errors.push(`${order.order_reference}: ${result.error}`);
  }

  const { error: saveError } = await admin
    .from("payment_worker_state")
    .update({
      last_sync_started_at: startedAt,
      last_sync_completed_at: new Date().toISOString(),
      last_sync_message_count: data?.length ?? 0,
      last_sync_matched_count: ordersMatched,
      last_sync_status: errors.length ? "error" : "success",
      last_error: errors.length ? errors.join("; ").slice(0, 500) : null,
    })
    .eq("id", "primary");
  if (saveError) console.error("[cashfree] could not save the recheck result:", saveError.message);

  return { ok: errors.length === 0, ordersChecked: data?.length ?? 0, ordersMatched, errors };
}
