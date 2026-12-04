import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { fetchPayment } from "@/lib/payments/razorpay";
import {
  computeFinancials,
  type FinancialSummary,
  type PaidBy,
} from "@/lib/finance/event-finance";

import { ISSUER } from "@/lib/finance/issuer";
export { ISSUER };

// ---------------------------------------------------------------------------
// Data loading
// ---------------------------------------------------------------------------

export interface ExpenseRow {
  id: string;
  description: string;
  category: string;
  amountPaise: number;
  paidBy: PaidBy;
  incurredOn: string;
  receiptPath: string | null;
  receiptMime: string | null;
  notes: string | null;
}

export interface EventFinance {
  event: { id: string; title: string; startsAt: string; venue: string | null };
  paymentCount: number;
  attendeeCount: number;
  expenses: ExpenseRow[];
  summary: FinancialSummary;
  /** False when a Razorpay fee lookup failed: the fee total is then a lower bound. */
  feesComplete: boolean;
  warnings: string[];
}

// The finance tables are newer than the generated Supabase types.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type LooseClient = { from: (table: string) => any };

interface RazorpayPaymentFinance {
  fee?: number | null;
  tax?: number | null;
  amount_refunded?: number | null;
}

export async function loadEventFinance(eventId: string): Promise<EventFinance | null> {
  const admin = createAdminClient();
  const db = admin as unknown as LooseClient;

  const { data: event } = await db
    .from("events")
    .select("id,title,starts_at,venue")
    .eq("id", eventId)
    .maybeSingle();
  if (!event) return null;

  const { data: orders, error: orderError } = await db
    .from("event_payment_orders")
    .select("order_reference,amount_paise,attendee_count,razorpay_payment_id,status,payment_gateway")
    .eq("event_id", eventId)
    .eq("payment_gateway", "razorpay")
    .in("status", ["reconciled", "verified"]);
  if (orderError) throw new Error(`Could not load orders: ${orderError.message}`);

  const settled = (orders ?? []) as Array<{
    order_reference: string;
    amount_paise: number;
    attendee_count: number;
    razorpay_payment_id: string | null;
  }>;

  const warnings: string[] = [];
  let grossPaise = 0;
  let refundedPaise = 0;
  let gatewayFeePaise = 0;
  let attendeeCount = 0;
  let feesComplete = true;

  for (const o of settled) {
    grossPaise += Number(o.amount_paise);
    attendeeCount += Number(o.attendee_count);
  }

  // Real fee + tax-on-fee and refunds come from Razorpay itself, five payments at a time.
  const withPayment = settled.filter((o) => o.razorpay_payment_id);
  for (let i = 0; i < withPayment.length; i += 5) {
    const batch = withPayment.slice(i, i + 5);
    const results = await Promise.allSettled(batch.map((o) => fetchPayment(o.razorpay_payment_id as string)));
    results.forEach((r, idx) => {
      if (r.status === "fulfilled") {
        const p = r.value as unknown as RazorpayPaymentFinance;
        gatewayFeePaise += Number(p.fee ?? 0) + Number(p.tax ?? 0);
        refundedPaise += Number(p.amount_refunded ?? 0);
      } else {
        feesComplete = false;
        warnings.push(`Could not read the Razorpay fee for ${batch[idx].order_reference}.`);
      }
    });
  }
  if (settled.length > withPayment.length) {
    feesComplete = false;
    warnings.push(`${settled.length - withPayment.length} settled order(s) have no Razorpay payment id, so their fees are unknown.`);
  }

  const { data: expenseRows, error: expenseError } = await db
    .from("event_expenses")
    .select("id,description,category,amount_paise,paid_by,incurred_on,receipt_path,receipt_mime,notes")
    .eq("event_id", eventId)
    .order("incurred_on", { ascending: true })
    .order("created_at", { ascending: true });
  if (expenseError) throw new Error(`Could not load expenses: ${expenseError.message}`);

  const expenses: ExpenseRow[] = ((expenseRows ?? []) as Array<Record<string, unknown>>).map((r) => ({
    id: String(r.id),
    description: String(r.description),
    category: String(r.category),
    amountPaise: Number(r.amount_paise),
    paidBy: r.paid_by as PaidBy,
    incurredOn: String(r.incurred_on),
    receiptPath: (r.receipt_path as string | null) ?? null,
    receiptMime: (r.receipt_mime as string | null) ?? null,
    notes: (r.notes as string | null) ?? null,
  }));

  const missingReceipts = expenses.filter((e) => !e.receiptPath).length;
  if (missingReceipts > 0) warnings.push(`${missingReceipts} expense(s) have no receipt attached.`);

  const summary = computeFinancials({
    grossPaise,
    refundedPaise,
    gatewayFeePaise,
    expenses: expenses.map((e) => ({ amountPaise: e.amountPaise, paidBy: e.paidBy })),
  });

  return {
    event: { id: event.id, title: event.title, startsAt: event.starts_at, venue: event.venue ?? null },
    paymentCount: settled.length,
    attendeeCount,
    expenses,
    summary,
    feesComplete,
    warnings,
  };
}

export interface ReceiptInput {
  orderReference: string;
  eventTitle: string;
  eventStartsAt: string;
  venue: string | null;
  payerName: string;
  payerEmail: string;
  payerWhatsapp?: string | null;
  payerOrganization?: string | null;
  attendeeCount: number;
  amountPaise: number;
  paymentMethod: string | null;
  razorpayPaymentId: string | null;
  paidAt: string | null;
}

export { buildReceiptPdf, buildInvoicePdf } from "@/lib/finance/receipt-pdf";
export { buildFinancialReportPdf } from "@/lib/finance/report-pdf";
