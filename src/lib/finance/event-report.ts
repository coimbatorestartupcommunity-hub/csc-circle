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

/** Issuer details printed on every receipt and report. Source: LIT Udyam certificate. */
export const ISSUER = {
  name: "Logic Intelligence Technologies",
  address: "Eachanari, Coimbatore, Tamil Nadu",
  udyam: "UDYAM-TN-03-0345274",
  taxNote: "Not registered under GST. No GST is charged or shown on this document.",
} as const;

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

// ---------------------------------------------------------------------------
// Final financial report
// ---------------------------------------------------------------------------

const CATEGORY_LABEL: Record<string, string> = {
  venue: "Venue",
  food: "Food",
  decor: "Decor",
  printing: "Printing",
  marketing: "Marketing",
  equipment: "Equipment",
  speaker: "Speaker",
  transport: "Transport",
  other: "Other",
};

const SHORT_NAMES: Record<PaidBy, string> = {
  csc: "CSC",
  rotaract_texcity: "Rotaract Texcity",
  she_builds: "She Builds",
  other: "Other",
};

function paidByLabel(p: PaidBy): string {
  return SHORT_NAMES[p];
}

export async function buildFinancialReportPdf(finance: EventFinance, opts: { includeReceipts: boolean }): Promise<Uint8Array> {
  const { doc, font } = await newDocument();
  const c = new Cursor(doc, font, FOOTER_TEXT);
  const s = finance.summary;

  c.text("FINAL FINANCIAL REPORT", { size: 18, gap: 2 });
  c.text(finance.event.title, { size: 12, gap: 2 });
  c.text(`${istDate(finance.event.startsAt)}${finance.event.venue ? `  |  ${finance.event.venue}` : ""}`, { size: 9, color: MUTED });
  c.text(`Prepared ${istDate(new Date())} by ${ISSUER.name} (Udyam ${ISSUER.udyam})`, { size: 8.5, color: MUTED });
  c.text(ISSUER.taxNote, { size: 8.5, color: MUTED, gap: 6 });
  c.rule(12);

  if (finance.warnings.length > 0) {
    c.text("Notes to check before sharing this report:", { size: 9.5 });
    finance.warnings.forEach((w) => c.text(`• ${w}`, { size: 9, color: MUTED, x: MARGIN + 8 }));
    c.rule(12);
  }

  c.text("1. Income", { size: 12, gap: 4 });
  c.row("Paid registrations", String(finance.paymentCount));
  c.row("Attendees", String(finance.attendeeCount));
  c.row("Ticket receipts (gross)", formatRupees(s.grossPaise));
  c.row("Refunds", `-${formatRupees(s.refundedPaise)}`);
  c.row("Collected", formatRupees(s.collectedPaise), { emphasis: true });
  c.rule(12);

  c.text("2. Deductions", { size: 12, gap: 4 });
  c.row(finance.feesComplete ? "Razorpay fees and tax on fees" : "Razorpay fees and tax on fees (incomplete, see notes)", `-${formatRupees(s.gatewayFeePaise)}`);
  c.row("Event expenses (itemised below)", `-${formatRupees(s.expensesPaise)}`);
  c.row("Net amount to share", formatRupees(s.netPaise), { size: 12, emphasis: true });
  c.rule(12);

  c.text("3. Equal three-way split (one-third each)", { size: 12, gap: 4 });
  const sc = [MARGIN, 290, 380, 470];
  c.tableRow(["Organisation", "Share", "Expenses advanced", "To be paid"], sc, 8.5, MUTED);
  for (const p of s.partners) {
    c.tableRow([p.name, formatRupees(p.sharePaise), formatRupees(p.advancedPaise), formatRupees(p.payoutPaise)], sc, 9);
  }
  if (s.expensesPaidByOtherPaise > 0) {
    c.text(`Expenses paid by others and not reimbursed through this split: ${formatRupees(s.expensesPaidByOtherPaise)}.`, { size: 8.5, color: MUTED });
  }
  c.text("\"To be paid\" is each organisation's share plus the expenses it paid from its own funds.", { size: 8.5, color: MUTED, gap: 4 });
  c.rule(12);

  c.text("4. Itemised expenses", { size: 12, gap: 4 });
  if (finance.expenses.length === 0) {
    c.text("No expenses were recorded.", { size: 9, color: MUTED });
  } else {
    const ec = [MARGIN, 112, 176, 396, 486];
    c.tableRow(["Date", "Category", "Description", "Paid by", "Amount"], ec, 8.5, MUTED);
    finance.expenses.forEach((e, i) => {
      c.tableRow(
        [e.incurredOn, CATEGORY_LABEL[e.category] ?? e.category, `${i + 1}. ${e.description}${e.receiptPath ? "" : " (no receipt)"}`, paidByLabel(e.paidBy), formatRupees(e.amountPaise)],
        ec,
        8.5,
      );
    });
  }
  c.rule(12);
  c.text(
    opts.includeReceipts
      ? "Receipts for the expenses above are attached at the end of this report, in the same order."
      : "Receipts are held by CSC and available on request.",
    { size: 8.5, color: MUTED },
  );
  c.drawFooter();

  if (opts.includeReceipts) await appendReceipts(doc, font, finance.expenses);
  return doc.save();
}

async function appendReceipts(doc: PDFDocument, font: PDFFont, expenses: ExpenseRow[]) {
  const admin = createAdminClient();
  for (let i = 0; i < expenses.length; i++) {
    const e = expenses[i];
    if (!e.receiptPath) continue;
    try {
      const { data, error } = await admin.storage.from("event-receipts").download(e.receiptPath);
      if (error || !data) throw new Error(error?.message ?? "empty download");
      const bytes = new Uint8Array(await data.arrayBuffer());
      const label = `Receipt ${i + 1}: ${e.description} (${formatRupees(e.amountPaise)})`;

      if (e.receiptMime === "application/pdf") {
        const src = await PDFDocument.load(bytes, { ignoreEncryption: true });
        const pages = await doc.copyPages(src, src.getPageIndices());
        pages.forEach((p, idx) => {
          doc.addPage(p);
          if (idx === 0) p.drawText(label, { x: 24, y: p.getHeight() - 16, size: 8, font, color: MUTED });
        });
      } else {
        const img = e.receiptMime === "image/png" ? await doc.embedPng(bytes) : e.receiptMime === "image/jpeg" ? await doc.embedJpg(bytes) : await embedAsPng(doc, bytes);
        const page = doc.addPage([PAGE_W, PAGE_H]);
        page.drawText(label, { x: MARGIN, y: PAGE_H - MARGIN, size: 9, font, color: MUTED });
        const maxW = PAGE_W - MARGIN * 2;
        const maxH = PAGE_H - MARGIN * 2 - 24;
        const scale = Math.min(maxW / img.width, maxH / img.height, 1);
        page.drawImage(img, { x: MARGIN, y: PAGE_H - MARGIN - 24 - img.height * scale, width: img.width * scale, height: img.height * scale });
      }
    } catch (err) {
      const page = doc.addPage([PAGE_W, PAGE_H]);
      page.drawText(`Receipt ${i + 1}: ${e.description}`, { x: MARGIN, y: PAGE_H - MARGIN, size: 10, font, color: INK });
      page.drawText("This receipt could not be attached automatically. Please obtain it from CSC.", { x: MARGIN, y: PAGE_H - MARGIN - 18, size: 9, font, color: MUTED });
      console.warn("[finance] receipt attach failed:", e.id, err instanceof Error ? err.message : err);
    }
  }
}

async function embedAsPng(doc: PDFDocument, bytes: Uint8Array) {
  const sharp = (await import("sharp")).default;
  const png = await sharp(Buffer.from(bytes)).png().toBuffer();
  return doc.embedPng(new Uint8Array(png));
}
