import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { fetchCashfreeOrderFees, fetchCashfreeRefunds, refundedPaise as sumRefundedPaise } from "@/lib/payments/cashfree";
import {
  computeFinancials,
  type FinancialSummary,
  type PaidBy,
  type ExpenseFundingSource,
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
  fundingSource?: ExpenseFundingSource;
}

export interface EventFinance {
  event: { id: string; title: string; startsAt: string; venue: string | null };
  paymentCount: number;
  attendeeCount: number;
  expenses: ExpenseRow[];
  summary: FinancialSummary;
  /** False when a gateway fee is not available yet (it appears after settlement): the fee total is then a lower bound. */
  feesComplete: boolean;
  warnings: string[];
}

// The finance tables are newer than the generated Supabase types.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type LooseClient = { from: (table: string) => any };

export async function loadEventFinance(eventId: string): Promise<EventFinance | null> {
  const admin = createAdminClient();
  const db = admin as unknown as LooseClient;

  const { data: event } = await db
    .from("events")
    .select("id,title,starts_at,venue,include_financial_reporting_package,financial_reporting_package_paise")
    .eq("id", eventId)
    .maybeSingle();
  if (!event) return null;

  const { data: orders, error: orderError } = await db
    .from("event_payment_orders")
    .select("order_reference,amount_paise,attendee_count,cashfree_payment_id,status,payment_gateway")
    .eq("event_id", eventId)
    .eq("payment_gateway", "cashfree")
    .in("status", ["reconciled", "verified"]);
  if (orderError) throw new Error(`Could not load orders: ${orderError.message}`);

  const settled = (orders ?? []) as Array<{
    order_reference: string;
    amount_paise: number;
    attendee_count: number;
    cashfree_payment_id: string | null;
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

  // Real fee + tax-on-fee and refunds come from Cashfree itself, five orders at a time. Our order
  // reference is the Cashfree order id.
  const withPayment = settled.filter((o) => o.cashfree_payment_id);
  let feesPending = 0;
  for (let i = 0; i < withPayment.length; i += 5) {
    const batch = withPayment.slice(i, i + 5);
    const results = await Promise.allSettled(
      batch.map(async (o) => {
        const [fees, refunds] = await Promise.all([
          fetchCashfreeOrderFees(o.order_reference),
          fetchCashfreeRefunds(o.order_reference),
        ]);
        return { fees, refunded: sumRefundedPaise(refunds) };
      }),
    );
    results.forEach((r, idx) => {
      if (r.status === "fulfilled") {
        refundedPaise += r.value.refunded;
        if (r.value.fees) gatewayFeePaise += r.value.fees.feePaise + r.value.fees.taxPaise;
        else feesPending += 1;
      } else {
        feesComplete = false;
        warnings.push(`Could not read the payment fee for ${batch[idx].order_reference}.`);
      }
    });
  }
  if (feesPending > 0) {
    feesComplete = false;
    warnings.push(`${feesPending} payment(s) are not settled yet, so Cashfree has not reported their fee. Regenerate the report after settlement for the exact fee.`);
  }
  if (settled.length > withPayment.length) {
    feesComplete = false;
    warnings.push(`${settled.length - withPayment.length} settled order(s) have no payment id, so their fees are unknown.`);
  }

  // Money collected through the earlier payment provider is outside this report.
  const { count: legacyCount } = await db
    .from("event_payment_orders")
    .select("id", { count: "exact", head: true })
    .eq("event_id", eventId)
    .eq("payment_gateway", "razorpay")
    .in("status", ["reconciled", "verified"]);
  if (legacyCount && legacyCount > 0) {
    warnings.push(`${legacyCount} earlier payment(s) were collected through the previous provider and are not included in these totals.`);
  }

  const { data: expenseRows, error: expenseError } = await db
    .from("event_expenses")
    .select("id,description,category,amount_paise,paid_by,funding_source,incurred_on,receipt_path,receipt_mime,notes")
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
    fundingSource: ((r.funding_source as ExpenseFundingSource | null) ?? "out_of_pocket_advance"),
  }));

  const missingReceipts = expenses.filter((e) => !e.receiptPath).length;
  if (missingReceipts > 0) warnings.push(`${missingReceipts} expense(s) have no receipt attached.`);

  const summary = computeFinancials({
    grossPaise,
    refundedPaise,
    gatewayFeePaise,
    packagePaise:
      (event as unknown as { include_financial_reporting_package?: boolean; financial_reporting_package_paise?: number })
        .include_financial_reporting_package
        ? Number((event as unknown as { financial_reporting_package_paise?: number }).financial_reporting_package_paise ?? 49_900)
        : 0,
    expenses: expenses.map((e) => ({
      amountPaise: e.amountPaise,
      paidBy: e.paidBy,
      fundingSource: e.fundingSource,
    })),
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
  gatewayPaymentId: string | null;
  paidAt: string | null;
}

export { buildReceiptPdf, buildInvoicePdf } from "@/lib/finance/receipt-pdf";
export { buildFinancialReportPdf } from "@/lib/finance/report-pdf";
