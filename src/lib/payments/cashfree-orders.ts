import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/database.types";
import { read } from "@/lib/supabase/read";
import { siteConfig } from "@/lib/content/site";
import { scheduleNotificationDelivery } from "@/lib/notifications/schedule";
import { dispatchTeamWhatsAppAlert } from "@/lib/services/team-alerts";
import {
  CashfreeApiError,
  cashfreeCustomerId,
  closeCashfreeOrder,
  createCashfreeOrder,
  fetchCashfreeOrder,
  fetchCashfreePayments,
  fetchCashfreeRefunds,
  formatINR,
  rupeesToPaise,
  type CashfreeOrder,
  type CashfreePayment,
  type CashfreeRefund,
} from "./cashfree";
import { confirmPaidOrder, queueTicketEmails } from "./fulfillment";

type Admin = SupabaseClient<Database>;
type Orders = Database["public"]["Tables"]["event_payment_orders"];
export type OrderRow = Orders["Row"];

/** Orders that can still be paid. */
const OPEN = ["pending", "processing"];
const isConfirmed = (order: Pick<OrderRow, "status">) => order.status === "verified" || order.status === "reconciled";

async function updateOrder(admin: Admin, id: string, patch: Orders["Update"]) {
  const { error } = await admin
    .from("event_payment_orders")
    .update({ ...patch, updated_at: new Date().toISOString() })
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
export async function ensureCashfreeCheckout(admin: Admin, order: OrderRow): Promise<CashfreeCheckoutSession> {
  if (order.cashfree_payment_session_id && order.cashfree_order_id) {
    return { paymentSessionId: order.cashfree_payment_session_id, cashfreeOrderId: order.cashfree_order_id };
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

/** Our order for a Cashfree order. Our order reference is Cashfree's order id. A failed read throws: it must not look like an unknown order. */
export async function findOrderForPayment(admin: Admin, orderReference: string): Promise<OrderRow | null> {
  return read(admin.from("event_payment_orders").select("*").eq("order_reference", orderReference).maybeSingle());
}

/**
 * Closes an order, here and at Cashfree, so that it can no longer be paid. Answers `paid` when the money had already
 * arrived: the order then stays as it is and must be confirmed.
 */
export async function closeOrder(
  admin: Admin,
  order: Pick<OrderRow, "id" | "order_reference">,
  status: "cancelled" | "expired" = "cancelled",
): Promise<{ paid: boolean }> {
  try {
    if ((await closeCashfreeOrder(order.order_reference)).paid) return { paid: true };
  } catch (err) {
    // Cashfree is out of reach. If the order is paid after all, the payment is confirmed or reported like any other.
    console.warn("[cashfree] order not closed at Cashfree:", order.order_reference, err instanceof Error ? err.message : err);
  }
  const { error } = await admin
    .from("event_payment_orders")
    .update({ status, updated_at: new Date().toISOString() })
    .eq("id", order.id)
    .in("status", OPEN);
  if (error) console.error("[cashfree] order not closed:", order.order_reference, error.message);
  return { paid: false };
}

/** Closes every open order of an event. Used when the event is cancelled: nobody may pay for it any more. */
export async function closeOrdersOfEvent(admin: Admin, eventId: string): Promise<void> {
  const orders = await read(admin.from("event_payment_orders").select("*").eq("event_id", eventId).in("status", OPEN).limit(200));
  for (const order of orders) {
    // Someone paid in the last moment: the payment is reported to the organisers, who refund it.
    if ((await closeOrder(admin, order)).paid) await settleCashfreePayment(admin, order, "recheck");
  }
}

export type SettleResult =
  | { ok: true }
  | {
      ok: false;
      error: string;
      retryable: boolean;
      /** `review`: the money arrived but the ticket could not be issued. The organisers have been told. */
      state: "not_paid" | "pending" | "refunded" | "review" | "error";
    };

/**
 * Confirms a Cashfree payment. Never trusts the caller: the order and its payments are read again from Cashfree, the
 * order must be PAID, and a successful payment in INR must cover the exact price. The payment is then recorded and the
 * order becomes a booking with a ticket for every person.
 */
export async function settleCashfreePayment(admin: Admin, order: OrderRow, source: "webhook" | "return" | "recheck"): Promise<SettleResult> {
  if (isConfirmed(order)) {
    if (order.paid_registration_id) await queueTicketEmails(admin, order, order.paid_registration_id);
    return { ok: true };
  }

  let cfOrder: CashfreeOrder;
  let payments: CashfreePayment[];
  let refunds: CashfreeRefund[];
  try {
    [cfOrder, payments, refunds] = await Promise.all([
      fetchCashfreeOrder(order.order_reference),
      fetchCashfreePayments(order.order_reference),
      // Only a payment that is looked at again later can have been refunded.
      source === "recheck" || !OPEN.includes(order.status) ? fetchCashfreeRefunds(order.order_reference) : [],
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

  // The money went back, so it no longer buys a ticket.
  if (refunds.some((refund) => refund.refund_status !== "CANCELLED")) {
    if (order.status !== "cancelled") {
      await updateOrder(admin, order.id, { status: "cancelled" });
      await admin.from("event_payment_events").insert({ order_id: order.id, event_type: "payment_refunded", details: {} });
    }
    return { ok: false, error: "The payment was refunded.", retryable: false, state: "refunded" };
  }

  // From here on the money has arrived. Whatever stops the ticket now is reported to the organisers.
  const paymentId = String(success.cf_payment_id);
  const method = success.payment_group ?? "online";
  const completedAt = new Date(success.payment_completion_time || success.payment_time || Date.now()).toISOString();

  // Recorded on the order first: the receipt and the invoice emailed with the ticket read it. A repeated report writes the
  // same values, and a unique index keeps one payment from belonging to two orders.
  await updateOrder(admin, order.id, {
    cashfree_payment_id: paymentId,
    cashfree_payment_method: method,
    cashfree_captured_at: completedAt,
  }).catch((e) => console.warn("[cashfree] could not record payment on the order:", e));

  const expectedPaise = Number(order.amount_paise);
  const paidPaise = rupeesToPaise(Number(success.payment_amount));
  if (
    cfOrder.order_currency !== "INR" ||
    success.payment_currency !== "INR" ||
    rupeesToPaise(Number(cfOrder.order_amount)) !== expectedPaise ||
    paidPaise < expectedPaise
  ) {
    return reportUnissuedTicket(admin, order, `The amount does not match: ${success.payment_amount} ${success.payment_currency} was paid, ${expectedPaise / 100} INR was expected.`);
  }

  // `utr` is unique, so a payment that is reported twice finds the same row.
  const utr = `CF${paymentId}`;
  const inserted = await admin
    .from("event_payment_evidence")
    .insert({
      bank: "OTHER",
      direction: "CREDIT",
      currency: "INR",
      // The price of the order. The customer may have paid a card fee on top of it.
      amount_paise: expectedPaise,
      receiving_account_suffix: "CASHFREE",
      utr,
      transaction_time: completedAt,
      // The database confirms an order only when the payment names its reference.
      transaction_info_raw: `CASHFREE ${method} ${utr} ${success.bank_reference ?? ""} ${order.order_reference}`.replace(/\s+/g, " "),
      payer_name: null,
      sender_email: "cashfree.com",
      message_id: `cashfree:${paymentId}`,
      subject: `Cashfree payment ${paymentId}`,
      auth_status: "authenticated",
      auth_details: { source: `cashfree_${source}`, verified: "api_refetch", method, paid_paise: paidPaise },
    })
    .select("id")
    .single();
  const evidenceId = inserted.data?.id ?? (await admin.from("event_payment_evidence").select("id").eq("utr", utr).maybeSingle()).data?.id;
  if (!evidenceId) {
    return { ok: false, error: `Could not record payment evidence: ${inserted.error?.message ?? "unknown"}`, retryable: true, state: "error" };
  }

  const result = await confirmPaidOrder(admin, order, evidenceId, `Cashfree ${method} payment ${utr}, ${formatINR(paidPaise)} (${source})`);
  if (!result.ok) {
    // A short outage: Cashfree reports the payment again. If the daily check meets the same problem, a person has to look.
    if (!result.refused && source !== "recheck") return { ok: false, error: result.error, retryable: true, state: "error" };
    return reportUnissuedTicket(admin, order, result.error);
  }

  // A second order the same person opened, for example in another tab, must not be paid as well.
  const { data: others } = await admin
    .from("event_payment_orders")
    .select("id,order_reference")
    .eq("event_id", order.event_id)
    .eq("email", order.email)
    .in("status", OPEN)
    .neq("id", order.id);
  for (const other of others ?? []) await closeOrder(admin, other);
  return { ok: true };
}

/**
 * The money has arrived, but the ticket could not be issued. The order is marked, the reason is kept for the payments page,
 * and the organisers are told by email and WhatsApp, once for each reason.
 */
async function reportUnissuedTicket(admin: Admin, order: OrderRow, reason: string): Promise<SettleResult> {
  const result: SettleResult = { ok: false, error: reason, retryable: false, state: "review" };
  const { data: last } = await admin
    .from("event_payment_events")
    .select("details")
    .eq("order_id", order.id)
    .eq("event_type", "ticket_not_issued")
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  // Fails when the person has a newer open order: there is only one open order per person. The page still shows the reason.
  await updateOrder(admin, order.id, { status: "needs_review" }).catch((e) => console.warn("[cashfree] order not marked:", order.order_reference, e));
  if ((last?.details as { reason?: string } | null | undefined)?.reason === reason) return result;

  await admin.from("event_payment_events").insert({ order_id: order.id, event_type: "ticket_not_issued", details: { reason } });
  const { data: event } = await admin.from("events").select("title").eq("id", order.event_id).maybeSingle();
  const eventTitle = event?.title ?? "CSC Circle Event";
  const { error } = await admin.from("notifications").insert({
    type: "email",
    channel: "email",
    audience: "admin",
    template_key: "PaymentNeedsAttention",
    status: "queued",
    payload: {
      eventTitle,
      name: order.full_name,
      reference: order.order_reference,
      email: order.email,
      phone: order.whatsapp,
      priceMinor: Number(order.amount_paise),
      reviewNote: reason,
    },
  });
  if (error) console.error("[cashfree] the administrators were not emailed:", order.order_reference, error.message);
  void dispatchTeamWhatsAppAlert({
    type: "payment_needs_attention",
    title: "Payment received, ticket not issued",
    fields: {
      Event: eventTitle,
      Name: order.full_name,
      Phone: order.whatsapp,
      Amount: formatINR(Number(order.amount_paise)),
      Order: order.order_reference,
      Reason: reason,
    },
    actionUrl: `${siteConfig.url}/admin/payments`,
  }).catch(() => undefined);
  scheduleNotificationDelivery();
  return result;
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
 * that is not confirmed and confirms the ones that were paid. Settling twice is harmless.
 */
export async function recheckOpenCashfreeOrders(admin: Admin): Promise<CashfreeRecheckSummary> {
  const startedAt = new Date().toISOString();
  const { data, error } = await admin
    .from("event_payment_orders")
    .select("*")
    .eq("payment_gateway", "cashfree")
    .not("status", "in", "(verified,reconciled)")
    .gte("created_at", new Date(Date.now() - RECHECK_DAYS * 86_400_000).toISOString())
    .order("created_at", { ascending: false })
    .limit(RECHECK_LIMIT);

  const errors: string[] = error ? [`Could not read open orders: ${error.message}`] : [];
  let ordersMatched = 0;
  for (const order of data ?? []) {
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
