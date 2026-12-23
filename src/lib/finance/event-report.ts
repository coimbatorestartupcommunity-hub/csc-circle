import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { fetchCashfreeRefunds, refundedPaise as sumRefundedPaise } from "@/lib/payments/cashfree";
import {
  computeFinancials,
  type EntryType,
  type FinancialSummary,
  type ExpenseFundingSource,
  calculatePlatformFeePaise,
} from "@/lib/finance/event-finance";
import type { FinancePanelEvent } from "@/lib/finance/panel-types";
import { loadFinanceSettings } from "@/lib/finance/finance-settings";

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
  paidBy: string;
  incurredOn: string;
  receiptPath: string | null;
  receiptMime: string | null;
  notes: string | null;
  fundingSource?: ExpenseFundingSource;
  entryType?: EntryType;
}

/** One confirmed payment, for the payment details in the report with receipts. */
export interface PaymentRow {
  orderReference: string;
  name: string;
  email: string;
  phone: string | null;
  organization: string | null;
  attendeeCount: number;
  /** Names of the others on the same payment, as typed when booking. */
  additionalAttendees: string | null;
  amountPaise: number;
  refundedPaise: number;
  paidAt: string | null;
}

export interface EventFinance {
  event: { id: string; title: string; startsAt: string; venue: string | null };
  paymentCount: number;
  attendeeCount: number;
  /** Attendees' personal data: used only when the report with receipts is built on the server. */
  payments: PaymentRow[];
  expenses: ExpenseRow[];
  summary: FinancialSummary;
  /** False when a refund could not be read from the payment provider: the refund total is then a lower bound. */
  feesComplete: boolean;
  warnings: string[];
  /** Set when an admin has closed this event's payments. */
  closedAt?: string | null;
  /** Date printed on the report (YYYY-MM-DD). Falls back to the closing date, then today. */
  reportDate?: string | null;
  /** Marks made-up preview data on the document itself. */
  sample?: boolean;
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
    .select("order_reference,amount_paise,attendee_count,cashfree_payment_id,full_name,email,whatsapp,organization,additional_attendee_names,cashfree_captured_at,matched_at")
    .eq("event_id", eventId)
    .eq("payment_gateway", "cashfree")
    .in("status", ["reconciled", "verified"]);
  if (orderError) throw new Error(`Could not load orders: ${orderError.message}`);

  const settled = (orders ?? []) as Array<{
    order_reference: string;
    amount_paise: number;
    attendee_count: number;
    cashfree_payment_id: string | null;
    full_name: string | null;
    email: string | null;
    whatsapp: string | null;
    organization: string | null;
    additional_attendee_names: string | null;
    cashfree_captured_at: string | null;
    matched_at: string | null;
  }>;

  const warnings: string[] = [];
  let grossPaise = 0;
  let refundedPaise = 0;
  let attendeeCount = 0;
  let feesComplete = true;

  for (const o of settled) {
    grossPaise += Number(o.amount_paise);
    attendeeCount += Number(o.attendee_count);
  }

  const gatewayFeePaise = calculatePlatformFeePaise(settled.map((o) => Number(o.amount_paise)));

  // Refunds come from Cashfree itself.
  const refundedByOrder = new Map<string, number>();
  const withPayment = settled.filter((o) => o.cashfree_payment_id);
  for (let i = 0; i < withPayment.length; i += 5) {
    const batch = withPayment.slice(i, i + 5);
    const results = await Promise.allSettled(
      batch.map(async (o) => {
        const refunds = await fetchCashfreeRefunds(o.order_reference);
        return { refunded: sumRefundedPaise(refunds) };
      }),
    );
    results.forEach((r, idx) => {
      if (r.status === "fulfilled") {
        refundedPaise += r.value.refunded;
        refundedByOrder.set(batch[idx].order_reference, r.value.refunded);
      } else {
        feesComplete = false;
        warnings.push(`Could not read the refund status for ${batch[idx].order_reference}.`);
      }
    });
  }
  const payments: PaymentRow[] = settled
    .map((o) => ({
      orderReference: o.order_reference,
      name: o.full_name?.trim() || "Name not given",
      email: o.email?.trim() ?? "",
      phone: o.whatsapp?.trim() || null,
      organization: o.organization?.trim() || null,
      attendeeCount: Number(o.attendee_count),
      additionalAttendees: (o.additional_attendee_names ?? "").split(/[\n,;]+/).map((n) => n.trim()).filter(Boolean).join(", ") || null,
      amountPaise: Number(o.amount_paise),
      refundedPaise: refundedByOrder.get(o.order_reference) ?? 0,
      paidAt: o.cashfree_captured_at ?? o.matched_at,
    }))
    .sort((a, b) => (a.paidAt ?? "").localeCompare(b.paidAt ?? ""));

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
    .select("id,description,category,amount_paise,paid_by,funding_source,entry_type,incurred_on,receipt_path,receipt_mime,notes")
    .eq("event_id", eventId)
    .order("incurred_on", { ascending: true })
    .order("created_at", { ascending: true });
  if (expenseError) throw new Error(`Could not load expenses: ${expenseError.message}`);

  const expenses: ExpenseRow[] = ((expenseRows ?? []) as Array<Record<string, unknown>>).map((r) => ({
    id: String(r.id),
    description: String(r.description),
    category: String(r.category),
    amountPaise: Number(r.amount_paise),
    paidBy: String(r.paid_by),
    incurredOn: String(r.incurred_on),
    receiptPath: (r.receipt_path as string | null) ?? null,
    receiptMime: (r.receipt_mime as string | null) ?? null,
    notes: (r.notes as string | null) ?? null,
    fundingSource: ((r.funding_source as ExpenseFundingSource | null) ?? "out_of_pocket_advance"),
    entryType: ((r.entry_type as EntryType | null) ?? "expense"),
  }));

  const settings = await loadFinanceSettings(eventId);
  const summary = computeFinancials({
    grossPaise,
    refundedPaise,
    gatewayFeePaise,
    pgTaxPaise: settings.pgTaxPaise,
    partners: settings.partners,
    reimbursedPartners: settings.reimbursedPartners,
    packagePaise:
      (event as unknown as { include_financial_reporting_package?: boolean; financial_reporting_package_paise?: number })
        .include_financial_reporting_package
        ? Number((event as unknown as { financial_reporting_package_paise?: number }).financial_reporting_package_paise ?? 49_900)
        : 0,
    expenses: expenses.map((e) => ({
      amountPaise: e.amountPaise,
      paidBy: e.paidBy,
      fundingSource: e.fundingSource,
      entryType: e.entryType,
    })),
  });

  return {
    event: { id: event.id, title: event.title, startsAt: event.starts_at, venue: event.venue ?? null },
    paymentCount: settled.length,
    attendeeCount,
    payments,
    expenses,
    summary,
    feesComplete,
    warnings,
    closedAt: settings.closedAt,
    reportDate: settings.reportDate,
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

/** What the finance screens need from an event's ledger. Storage paths stay on the server. */
export function toFinancePanelEvent(f: EventFinance): FinancePanelEvent {
  return {
    id: f.event.id,
    title: f.event.title,
    paymentCount: f.paymentCount,
    attendeeCount: f.attendeeCount,
    feesComplete: f.feesComplete,
    warnings: f.warnings,
    closedAt: f.closedAt ?? null,
    reportDate: f.reportDate ?? null,
    summary: { ...f.summary, partners: f.summary.partners.map(({ logo, ...p }) => ({ ...p, hasLogo: Boolean(logo) })) },
    expenses: f.expenses.map((e) => ({
      id: e.id, description: e.description, category: e.category, amountPaise: e.amountPaise, paidBy: e.paidBy,
      fundingSource: e.fundingSource, entryType: e.entryType, incurredOn: e.incurredOn, notes: e.notes, hasReceipt: Boolean(e.receiptPath),
    })),
  };
}
