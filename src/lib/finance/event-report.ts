import "server-only";
import { readFile } from "node:fs/promises";
import path from "node:path";
import fontkit from "@pdf-lib/fontkit";
import { PDFDocument, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import { createAdminClient } from "@/lib/supabase/admin";
import { fetchPayment } from "@/lib/payments/razorpay";
import {
  computeFinancials,
  formatRupees,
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

// ---------------------------------------------------------------------------
// PDF helpers (black and white print style, per the design kit's document rules)
// ---------------------------------------------------------------------------

const INK = rgb(0.07, 0.09, 0.15);
const MUTED = rgb(0.32, 0.4, 0.48);
const RULE = rgb(0.75, 0.78, 0.82);
const PAGE_W = 595.28;
const PAGE_H = 841.89;
const MARGIN = 48;

async function newDocument() {
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  const fontBytes = await readFile(path.join(process.cwd(), "public", "fonts", "agreements", "PlusJakartaSans.ttf"));
  // Ligatures are off: pdf-lib ignores the kerning they rely on, which leaves gaps such as "Eff ective"
  const font = await doc.embedFont(new Uint8Array(fontBytes), {
    subset: true,
    features: { calt: false, clig: false, liga: false, rlig: false, dlig: false, ccmp: false },
  });
  return { doc, font };
}

class Cursor {
  page: PDFPage;
  y: number;
  constructor(
    private doc: PDFDocument,
    private font: PDFFont,
    private footer: string,
  ) {
    this.page = doc.addPage([PAGE_W, PAGE_H]);
    this.y = PAGE_H - MARGIN;
  }
  ensure(space: number) {
    if (this.y - space < MARGIN + 36) this.newPage();
  }
  newPage() {
    this.drawFooter();
    this.page = this.doc.addPage([PAGE_W, PAGE_H]);
    this.y = PAGE_H - MARGIN;
  }
  drawFooter() {
    this.page.drawLine({ start: { x: MARGIN, y: MARGIN + 22 }, end: { x: PAGE_W - MARGIN, y: MARGIN + 22 }, thickness: 0.5, color: RULE });
    this.page.drawText(this.footer, { x: MARGIN, y: MARGIN + 8, size: 7.5, font: this.font, color: MUTED });
  }
  text(value: string, opts: { size?: number; x?: number; color?: ReturnType<typeof rgb>; gap?: number; maxWidth?: number } = {}) {
    const size = opts.size ?? 10;
    const x = opts.x ?? MARGIN;
    const maxWidth = opts.maxWidth ?? PAGE_W - MARGIN - x;
    for (const line of wrap(value, this.font, size, maxWidth)) {
      this.ensure(size + 4);
      this.page.drawText(line, { x, y: this.y - size, size, font: this.font, color: opts.color ?? INK });
      this.y -= size + 4;
    }
    this.y -= opts.gap ?? 0;
  }
  rule(gap = 8) {
    this.ensure(gap + 2);
    this.page.drawLine({ start: { x: MARGIN, y: this.y - gap / 2 }, end: { x: PAGE_W - MARGIN, y: this.y - gap / 2 }, thickness: 0.5, color: RULE });
    this.y -= gap;
  }
  /** Left label, right-aligned value. */
  row(label: string, value: string, opts: { size?: number; emphasis?: boolean } = {}) {
    const size = opts.size ?? 10;
    this.ensure(size + 6);
    this.page.drawText(label, { x: MARGIN, y: this.y - size, size, font: this.font, color: opts.emphasis ? INK : MUTED });
    const w = this.font.widthOfTextAtSize(value, size);
    this.page.drawText(value, { x: PAGE_W - MARGIN - w, y: this.y - size, size, font: this.font, color: INK });
    this.y -= size + 6;
  }
  /** Table row with fixed column x-offsets; last column right-aligned. */
  tableRow(cells: string[], cols: number[], size = 9, color = INK) {
    this.ensure(size + 8);
    cells.forEach((cell, i) => {
      const isLast = i === cells.length - 1;
      const maxW = (isLast ? PAGE_W - MARGIN : cols[i + 1]) - cols[i] - 8;
      let t = cell;
      while (t.length > 1 && this.font.widthOfTextAtSize(t, size) > maxW) t = t.slice(0, -2) + "…";
      const x = isLast ? PAGE_W - MARGIN - this.font.widthOfTextAtSize(t, size) : cols[i];
      this.page.drawText(t, { x, y: this.y - size, size, font: this.font, color });
    });
    this.y -= size + 7;
  }
}

function wrap(value: string, font: PDFFont, size: number, maxWidth: number): string[] {
  const lines: string[] = [];
  for (const paragraph of value.split("\n")) {
    let line = "";
    for (const word of paragraph.split(/\s+/).filter(Boolean)) {
      const next = line ? `${line} ${word}` : word;
      if (font.widthOfTextAtSize(next, size) <= maxWidth) line = next;
      else {
        if (line) lines.push(line);
        line = word;
      }
    }
    lines.push(line);
  }
  return lines;
}

const FOOTER_TEXT =
  "Connect • Build • Grow  |  Coimbatore Startup Community  |  Powered by Logic Intelligence Technologies";

function istDate(iso: string | Date): string {
  return new Date(iso).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: true });
}

// ---------------------------------------------------------------------------
// Payment receipt
// ---------------------------------------------------------------------------

export interface ReceiptInput {
  orderReference: string;
  eventTitle: string;
  eventStartsAt: string;
  venue: string | null;
  payerName: string;
  payerEmail: string;
  attendeeCount: number;
  amountPaise: number;
  paymentMethod: string | null;
  razorpayPaymentId: string | null;
  paidAt: string | null;
}

export async function buildReceiptPdf(r: ReceiptInput): Promise<Uint8Array> {
  const { doc, font } = await newDocument();
  const c = new Cursor(doc, font, FOOTER_TEXT);

  c.text(ISSUER.name, { size: 16, gap: 2 });
  c.text(ISSUER.address, { size: 9, color: MUTED });
  c.text(`Udyam Registration: ${ISSUER.udyam}`, { size: 9, color: MUTED, gap: 14 });
  c.text("PAYMENT RECEIPT", { size: 20, gap: 4 });
  c.text(ISSUER.taxNote, { size: 8.5, color: MUTED, gap: 6 });
  c.rule(14);

  c.row("Receipt number", r.orderReference);
  c.row("Date", istDate(r.paidAt ?? new Date()));
  c.row("Received from", r.payerName);
  c.row("Email", r.payerEmail);
  c.rule(14);

  c.row("Event", r.eventTitle);
  c.row("Event date", istDate(r.eventStartsAt));
  if (r.venue) c.row("Venue", r.venue);
  c.row("Attendees", String(r.attendeeCount));
  c.rule(14);

  c.row("Payment method", r.paymentMethod ? r.paymentMethod.toUpperCase() : "Razorpay");
  if (r.razorpayPaymentId) c.row("Razorpay payment ID", r.razorpayPaymentId);
  c.row("Amount received (INR)", formatRupees(r.amountPaise), { size: 13, emphasis: true });
  c.rule(14);

  c.text(
    "Entry fee includes food. This is a computer-generated receipt and needs no signature. " +
      "The event is organised jointly by Coimbatore Startup Community, Rotaract Club of Coimbatore Texcity and She Builds Coimbatore.",
    { size: 8.5, color: MUTED },
  );
  c.drawFooter();
  return doc.save();
}

export { buildFinancialReportPdf } from "@/lib/finance/report-pdf";
