import "server-only";
import { readFile } from "node:fs/promises";
import path from "node:path";
import fontkit from "@pdf-lib/fontkit";
import sharp from "sharp";
import { PDFDocument, StandardFonts, rgb, type PDFEmbeddedPage, type PDFFont, type PDFImage, type PDFPage } from "pdf-lib";
import { createAdminClient } from "@/lib/supabase/admin";
import { PARTNER_NAMES, PARTNER_KEYS, formatRupees, type PaidBy } from "@/lib/finance/event-finance";
import { ISSUER } from "@/lib/finance/issuer";
import type { EventFinance, ExpenseRow } from "@/lib/finance/event-report";

/**
 * Final financial report PDF (with or without the expense receipts attached).
 *
 * Layout, top to bottom: a letterhead with the CSC Circle logo on every page, a title block, summary figures,
 * then numbered sections (income and expenditure, equal split, itemised expenses, notes, sign-off). With
 * receipts, an annexure index follows and every receipt sits on its own framed page, so the logo, reference
 * and "Page X of Y" appear on all pages. Colours follow the CSC Circle brand tokens.
 */

// Brand colours (globals.css --brand-*)
const INK = rgb(18 / 255, 24 / 255, 38 / 255);
const SECONDARY = rgb(51 / 255, 65 / 255, 85 / 255);
const MUTED = rgb(82 / 255, 103 / 255, 124 / 255);
const ACCENT = rgb(109 / 255, 74 / 255, 255 / 255);
const SOFT = rgb(241 / 255, 236 / 255, 255 / 255);
const CLOUD = rgb(247 / 255, 249 / 255, 252 / 255);
const BORDER = rgb(223 / 255, 231 / 255, 239 / 255);
const AMBER_BG = rgb(255 / 255, 244 / 255, 217 / 255);
const AMBER_TEXT = rgb(120 / 255, 80 / 255, 0 / 255);
const WHITE = rgb(1, 1, 1);

const PAGE_W = 595.28;
const PAGE_H = 841.89;
const M = 44;
const CONTENT_W = PAGE_W - M * 2;
const TOP = PAGE_H - M - 66; // first content line under the letterhead
const BOTTOM = M + 36; // last content line above the footer

const PLAIN_TEXT = { calt: false, clig: false, liga: false, rlig: false, dlig: false, ccmp: false };

/** The bold face is a built-in font that only covers basic Latin, so bold text is reduced to plain ASCII. */
function ascii(value: string): string {
  return value
    .replace(/[–—]/g, "-")
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/₹/g, "Rs. ")
    .replace(/[•·]/g, "|")
    .replace(/[^\x20-\x7e]/g, "");
}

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
const PAID_BY_LABEL: Record<PaidBy, string> = {
  csc: "CSC",
  rotaract_texcity: "Rotaract Texcity",
  she_builds: "She Builds",
  other: "Other",
};
const dateOnly = (iso: string | Date) =>
  new Date(iso).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", day: "2-digit", month: "short", year: "numeric" });
const dateTime = (iso: string | Date) =>
  new Date(iso).toLocaleString("en-IN", {
    timeZone: "Asia/Kolkata", day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: true,
  }) + " IST";

type Align = "left" | "right" | "center";
interface Column { title: string; width: number; align?: Align }

class Report {
  readonly doc: PDFDocument;
  readonly sans: PDFFont;
  readonly bold: PDFFont;
  private readonly logo: PDFImage | null;
  private readonly letterheadRight: string;
  readonly footerRef: string;
  private readonly docTitle: string;
  page!: PDFPage;
  y = 0;

  private constructor(doc: PDFDocument, sans: PDFFont, bold: PDFFont, logo: PDFImage | null, letterheadRight: string, footerRef: string, docTitle: string) {
    this.doc = doc;
    this.sans = sans;
    this.bold = bold;
    this.logo = logo;
    this.letterheadRight = letterheadRight;
    this.footerRef = footerRef;
    this.docTitle = docTitle;
  }

  static async create(letterheadRight: string, footerRef: string, docTitle = "Final Financial Report") {
    const doc = await PDFDocument.create();
    doc.registerFontkit(fontkit);
    const fontBytes = await readFile(path.join(process.cwd(), "public", "fonts", "agreements", "PlusJakartaSans.ttf"));
    // Ligatures are off: pdf-lib ignores the kerning they rely on, which leaves gaps such as "Eff ective".
    const sans = await doc.embedFont(new Uint8Array(fontBytes), { subset: true, features: PLAIN_TEXT });
    const bold = await doc.embedFont(StandardFonts.HelveticaBold);
    let logo: PDFImage | null = null;
    try {
      const raw = await readFile(path.join(process.cwd(), "public", "brand", "csc-circle-seal.png"));
      logo = await doc.embedPng(new Uint8Array(await sharp(raw).resize(240, 240, { fit: "inside" }).png().toBuffer()));
    } catch (err) {
      console.warn("[finance] logo could not be loaded:", err instanceof Error ? err.message : err);
    }
    doc.setTitle(docTitle);
    doc.setAuthor(ISSUER.name);
    doc.setCreator("CSC Circle");
    const report = new Report(doc, sans, bold, logo, letterheadRight, footerRef, docTitle);
    report.newPage();
    return report;
  }

  // ---- pages ---------------------------------------------------------------

  newPage() {
    this.page = this.doc.addPage([PAGE_W, PAGE_H]);
    this.drawLetterhead();
    this.y = TOP;
  }

  private drawLetterhead() {
    const p = this.page;
    const top = PAGE_H - M;
    if (this.logo) p.drawImage(this.logo, { x: M, y: top - 34, width: 34, height: 34 });
    const textX = M + (this.logo ? 44 : 0);
    p.drawText("CSC Circle", { x: textX, y: top - 15, size: 14, font: this.bold, color: INK });
    p.drawText("COIMBATORE STARTUP COMMUNITY", { x: textX, y: top - 28, size: 6.5, font: this.sans, color: MUTED });
    const right = this.letterheadRight;
    const w = this.sans.widthOfTextAtSize(right, 8);
    p.drawText(right, { x: PAGE_W - M - w, y: top - 16, size: 8, font: this.sans, color: MUTED });
    p.drawRectangle({ x: M, y: top - 46, width: CONTENT_W, height: 0.6, color: BORDER });
    p.drawRectangle({ x: M, y: top - 46.6, width: 56, height: 2, color: ACCENT });
  }

  drawFooters() {
    const pages = this.doc.getPages();
    const total = pages.length;
    pages.forEach((p, i) => {
      p.drawRectangle({ x: M, y: M + 24, width: CONTENT_W, height: 0.5, color: BORDER });
      p.drawText(`CSC Circle  |  ${this.docTitle}  |  ${this.footerRef}`, { x: M, y: M + 11, size: 7.5, font: this.sans, color: MUTED });
      const label = `Page ${i + 1} of ${total}`;
      p.drawText(label, { x: PAGE_W - M - this.sans.widthOfTextAtSize(label, 7.5), y: M + 11, size: 7.5, font: this.sans, color: MUTED });
      const tag = "Connect • Build • Grow  |  Coimbatore Startup Community  |  Powered by Logic Intelligence Technologies";
      p.drawText(tag, { x: M, y: M, size: 6.5, font: this.sans, color: MUTED });
    });
  }

  ensure(height: number) {
    if (this.y - height < BOTTOM) this.newPage();
  }

  // ---- text ----------------------------------------------------------------

  wrap(value: string, font: PDFFont, size: number, maxWidth: number): string[] {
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

  /** Fake-bold for text that may contain ₹ (the built-in bold face cannot draw it). */
  strong(text: string, x: number, y: number, size: number, color = INK) {
    this.page.drawText(text, { x, y, size, font: this.sans, color });
    this.page.drawText(text, { x: x + 0.35, y, size, font: this.sans, color });
  }

  /** A paragraph with comfortable leading and a clear gap after it. */
  paragraph(text: string, opts: { size?: number; color?: ReturnType<typeof rgb>; x?: number; maxWidth?: number; gap?: number } = {}) {
    const size = opts.size ?? 9;
    const leading = Math.round(size * 1.55 * 10) / 10;
    const x = opts.x ?? M;
    const maxWidth = opts.maxWidth ?? PAGE_W - M - x;
    for (const line of this.wrap(text, this.sans, size, maxWidth)) {
      this.ensure(leading);
      this.page.drawText(line, { x, y: this.y - size, size, font: this.sans, color: opts.color ?? SECONDARY });
      this.y -= leading;
    }
    this.y -= opts.gap ?? 8;
  }

  bullets(items: string[], opts: { size?: number; color?: ReturnType<typeof rgb> } = {}) {
    const size = opts.size ?? 9;
    const leading = Math.round(size * 1.55 * 10) / 10;
    for (const item of items) {
      const lines = this.wrap(item, this.sans, size, CONTENT_W - 16);
      this.ensure(leading * lines.length);
      this.page.drawCircle({ x: M + 4, y: this.y - size / 2 - 0.5, size: 1.6, color: ACCENT });
      lines.forEach((line, i) => {
        this.page.drawText(line, { x: M + 14, y: this.y - size - leading * i, size, font: this.sans, color: opts.color ?? SECONDARY });
      });
      this.y -= leading * lines.length + 3;
    }
    this.y -= 5;
  }

  heading(number: string, title: string) {
    this.ensure(64);
    this.y -= 12;
    this.page.drawRectangle({ x: M, y: this.y - 14, width: 3, height: 15, color: ACCENT });
    this.page.drawText(ascii(`${number}  ${title}`), { x: M + 11, y: this.y - 11, size: 12, font: this.bold, color: INK });
    this.y -= 28;
  }

  // ---- blocks --------------------------------------------------------------

  card(height: number, fill = CLOUD) {
    this.page.drawRectangle({ x: M, y: this.y - height, width: CONTENT_W, height, color: fill, borderColor: BORDER, borderWidth: 0.6 });
  }

  /** Title block: report name, event name and a details card. */
  titleBlock(finance: EventFinance) {
    const { event } = finance;
    this.page.drawText("FINAL FINANCIAL REPORT", { x: M, y: this.y - 8, size: 8, font: this.bold, color: ACCENT });
    this.y -= 22;
    this.page.drawText(ascii("Event Income, Expenses and Revenue Split"), { x: M, y: this.y - 16, size: 19, font: this.bold, color: INK });
    this.y -= 30;
    for (const line of this.wrap(event.title, this.sans, 13, CONTENT_W)) {
      this.page.drawText(line, { x: M, y: this.y - 13, size: 13, font: this.sans, color: SECONDARY });
      this.y -= 19;
    }
    this.y -= 6;

    const colW = (CONTENT_W - 36) / 2;
    const pairs: Array<[string, string]> = [
      ["EVENT DATE", dateTime(event.startsAt)],
      ["VENUE", event.venue ?? "To be confirmed"],
      ["PREPARED ON", dateTime(new Date())],
      ["PREPARED BY", `${ISSUER.name}  |  Udyam ${ISSUER.udyam}`],
    ];
    const organisers = PARTNER_KEYS.map((k) => PARTNER_NAMES[k]).join(", ");
    const cellLines = (value: string, w: number) => this.wrap(value, this.sans, 9, w);
    const rowH = (a: string, b: string) => 12 + 14 + Math.max(cellLines(a, colW).length, cellLines(b, colW).length) * 13 + 6;
    const row1 = rowH(pairs[0][1], pairs[1][1]);
    const row2 = rowH(pairs[2][1], pairs[3][1]);
    const orgLines = cellLines(organisers, CONTENT_W - 36);
    const row3 = 12 + 14 + orgLines.length * 13 + 6;
    const total = row1 + row2 + row3 + 4;
    this.ensure(total + 10);
    this.card(total);
    let cy = this.y - 6;
    const drawPair = (label: string, value: string, x: number, w: number, y: number) => {
      this.page.drawText(label, { x, y: y - 12, size: 6.8, font: this.bold, color: MUTED });
      cellLines(value, w).forEach((l, i) => this.page.drawText(l, { x, y: y - 26 - i * 13, size: 9, font: this.sans, color: INK }));
    };
    drawPair(pairs[0][0], pairs[0][1], M + 18, colW, cy);
    drawPair(pairs[1][0], pairs[1][1], M + 18 + colW, colW, cy);
    cy -= row1;
    drawPair(pairs[2][0], pairs[2][1], M + 18, colW, cy);
    drawPair(pairs[3][0], pairs[3][1], M + 18 + colW, colW, cy);
    cy -= row2;
    drawPair("ORGANISED JOINTLY BY", organisers, M + 18, CONTENT_W - 36, cy);
    this.y -= total + 14;
  }

  tiles(items: Array<{ label: string; value: string; note: string; accent?: boolean }>) {
    const gap = 10;
    const w = (CONTENT_W - gap * (items.length - 1)) / items.length;
    const h = 70;
    this.ensure(h + 12);
    items.forEach((t, i) => {
      const x = M + i * (w + gap);
      this.page.drawRectangle({
        x, y: this.y - h, width: w, height: h,
        color: t.accent ? SOFT : CLOUD, borderColor: t.accent ? ACCENT : BORDER, borderWidth: t.accent ? 0.9 : 0.6,
      });
      this.page.drawText(ascii(t.label.toUpperCase()), { x: x + 12, y: this.y - 18, size: 6.8, font: this.bold, color: MUTED });
      this.strong(t.value, x + 12, this.y - 40, 15, INK);
      this.page.drawText(t.note, { x: x + 12, y: this.y - 57, size: 7.5, font: this.sans, color: MUTED });
    });
    this.y -= h + 14;
  }

  /** A table with a shaded header, wrapped cells, zebra rows and an optional totals row. Repeats its header across pages. */
  table(cols: Column[], rows: string[][], opts: { total?: string[]; emphasise?: number[]; size?: number } = {}) {
    const size = opts.size ?? 8.5;
    const leading = 12;
    const pad = 6;
    const xs: number[] = [];
    let acc = M;
    for (const c of cols) { xs.push(acc); acc += c.width; }

    const drawHeader = () => {
      this.ensure(26);
      this.page.drawRectangle({ x: M, y: this.y - 22, width: CONTENT_W, height: 22, color: SOFT });
      cols.forEach((c, i) => {
        const t = ascii(c.title.toUpperCase());
        const tw = this.bold.widthOfTextAtSize(t, 6.8);
        const x = c.align === "right" ? xs[i] + c.width - pad - tw : c.align === "center" ? xs[i] + (c.width - tw) / 2 : xs[i] + pad;
        this.page.drawText(t, { x, y: this.y - 14, size: 6.8, font: this.bold, color: INK });
      });
      this.y -= 22;
    };
    const drawRow = (cells: string[], index: number, mode: "body" | "total" | "emphasis") => {
      const lines = cells.map((cell, i) => this.wrap(cell, this.sans, size, cols[i].width - pad * 2));
      const h = Math.max(...lines.map((l) => l.length), 1) * leading + 11;
      if (this.y - h < BOTTOM) {
        this.newPage();
        drawHeader();
      }
      if (mode === "total") this.page.drawRectangle({ x: M, y: this.y - h, width: CONTENT_W, height: h, color: SOFT });
      else if (mode === "emphasis") this.page.drawRectangle({ x: M, y: this.y - h, width: CONTENT_W, height: h, color: CLOUD });
      else if (index % 2 === 1) this.page.drawRectangle({ x: M, y: this.y - h, width: CONTENT_W, height: h, color: CLOUD });
      this.page.drawRectangle({ x: M, y: this.y - h, width: CONTENT_W, height: mode === "total" ? 1 : 0.5, color: mode === "total" ? INK : BORDER });
      lines.forEach((cellLines, i) => {
        cellLines.forEach((line, li) => {
          const tw = this.sans.widthOfTextAtSize(line, size);
          const x = cols[i].align === "right" ? xs[i] + cols[i].width - pad - tw : cols[i].align === "center" ? xs[i] + (cols[i].width - tw) / 2 : xs[i] + pad;
          const y = this.y - 14 - li * leading;
          if (mode === "body") this.page.drawText(line, { x, y, size, font: this.sans, color: INK });
          else this.strong(line, x, y, size);
        });
      });
      this.y -= h;
    };

    drawHeader();
    rows.forEach((r, i) => drawRow(r, i, opts.emphasise?.includes(i) ? "emphasis" : "body"));
    if (opts.total) drawRow(opts.total, rows.length, "total");
    this.y -= 12;
  }

  notice(text: string) {
    const lines = this.wrap(text, this.sans, 8.5, CONTENT_W - 28);
    const h = lines.length * 13 + 16;
    this.ensure(h + 10);
    this.page.drawRectangle({ x: M, y: this.y - h, width: CONTENT_W, height: h, color: AMBER_BG, borderColor: rgb(0.93, 0.8, 0.45), borderWidth: 0.6 });
    lines.forEach((l, i) => this.page.drawText(l, { x: M + 14, y: this.y - 17 - i * 13, size: 8.5, font: this.sans, color: AMBER_TEXT }));
    this.y -= h + 12;
  }

  signatures() {
    const gap = 12;
    const w = (CONTENT_W - gap * 2) / 3;
    const h = 128;
    this.ensure(h + 12);
    PARTNER_KEYS.forEach((key, i) => {
      const x = M + i * (w + gap);
      this.page.drawRectangle({ x, y: this.y - h, width: w, height: h, borderColor: BORDER, borderWidth: 0.8, color: WHITE });
      this.page.drawText("FOR", { x: x + 10, y: this.y - 17, size: 6.5, font: this.bold, color: MUTED });
      this.wrap(PARTNER_NAMES[key], this.sans, 8.5, w - 20).forEach((l, li) =>
        this.strong(l, x + 10, this.y - 30 - li * 11, 8.5),
      );
      this.page.drawRectangle({ x: x + 10, y: this.y - 80, width: w - 20, height: 0.6, color: MUTED });
      this.page.drawText("Authorised signatory", { x: x + 10, y: this.y - 92, size: 7, font: this.sans, color: MUTED });
      this.page.drawText("Name: ____________________", { x: x + 10, y: this.y - 106, size: 7, font: this.sans, color: MUTED });
      this.page.drawText("Date: _____ / _____ / _______", { x: x + 10, y: this.y - 119, size: 7, font: this.sans, color: MUTED });
    });
    this.y -= h + 10;
  }
}

// ---------------------------------------------------------------------------
// Public builder
// ---------------------------------------------------------------------------

/** Supplies the bytes of an expense receipt. The default reads the private storage bucket. */
export type ReceiptSource = (expense: ExpenseRow) => Promise<{ bytes: Uint8Array; mime: string | null }>;

export async function buildFinancialReportPdf(
  finance: EventFinance,
  opts: { includeReceipts: boolean; receiptSource?: ReceiptSource },
): Promise<Uint8Array> {
  const s = finance.summary;
  const ref = `FIN-${finance.event.id.replace(/[^0-9a-z]/gi, "").slice(0, 8).toUpperCase()}`;
  const r = await Report.create(finance.event.title.length > 46 ? `${finance.event.title.slice(0, 44)}...` : finance.event.title, `Ref ${ref}`);

  r.titleBlock(finance);

  if (finance.warnings.length > 0) {
    r.notice(`Please check before sharing this report: ${finance.warnings.join(" ")}`);
  }

  const deductions = s.gatewayFeePaise + s.expensesPaise;
  r.tiles([
    { label: "Collected", value: formatRupees(s.collectedPaise), note: `${finance.paymentCount} registrations  |  ${finance.attendeeCount} attendees` },
    { label: "Total deductions", value: formatRupees(deductions), note: "Gateway fees and event expenses" },
    { label: "Net amount to share", value: formatRupees(s.netPaise), note: "Divided equally three ways", accent: true },
  ]);

  // 1. Income and expenditure ------------------------------------------------
  r.heading("1.", "Income and Expenditure");
  r.paragraph("This statement shows the money collected from ticket sales and what was deducted before the balance is shared between the three organising partners.", { gap: 10 });
  r.table(
    [{ title: "Description", width: CONTENT_W - 130 }, { title: "Amount (INR)", width: 130, align: "right" }],
    [
      ["Ticket receipts (gross)", formatRupees(s.grossPaise)],
      ["Less: refunds", `-${formatRupees(s.refundedPaise)}`],
      ["Collected (A)", formatRupees(s.collectedPaise)],
      [finance.feesComplete ? "Less: payment gateway fees and tax on those fees" : "Less: payment gateway fees and tax on those fees (incomplete, see Notes)", `-${formatRupees(s.gatewayFeePaise)}`],
      ["Less: event expenses (itemised in Section 3)", `-${formatRupees(s.expensesPaise)}`],
    ],
    { emphasise: [2], total: ["Net amount to share (B)", formatRupees(s.netPaise)] },
  );

  // 2. Equal split -----------------------------------------------------------
  r.heading("2.", "Equal Three-Way Revenue Split");
  r.paragraph("The net amount is divided equally, one third to each organisation. Each partner is also reimbursed for any event expense it paid from its own funds, so the amount payable is its equal share plus the expenses it advanced.", { gap: 10 });
  const totals = s.partners.reduce(
    (a, p) => ({ share: a.share + p.sharePaise, advanced: a.advanced + p.advancedPaise, payout: a.payout + p.payoutPaise }),
    { share: 0, advanced: 0, payout: 0 },
  );
  r.table(
    [
      { title: "Organisation", width: CONTENT_W - 330 },
      { title: "Equal share (1/3)", width: 110, align: "right" },
      { title: "Expenses advanced", width: 110, align: "right" },
      { title: "Amount payable", width: 110, align: "right" },
    ],
    s.partners.map((p) => [p.name, formatRupees(p.sharePaise), formatRupees(p.advancedPaise), formatRupees(p.payoutPaise)]),
    { total: ["Total", formatRupees(totals.share), formatRupees(totals.advanced), formatRupees(totals.payout)] },
  );
  if (s.expensesPaidByOtherPaise > 0) {
    r.paragraph(`Expenses paid by others and not reimbursed through this split: ${formatRupees(s.expensesPaidByOtherPaise)}.`, { size: 8.5, color: MUTED });
  }

  // 3. Expenses --------------------------------------------------------------
  r.heading("3.", "Itemised Expenses");
  if (finance.expenses.length === 0) {
    r.paragraph("No expenses were recorded for this event.", { color: MUTED });
  } else {
    r.table(
      [
        { title: "No.", width: 28, align: "center" },
        { title: "Date", width: 72 },
        { title: "Category", width: 60 },
        { title: "Description", width: CONTENT_W - 28 - 72 - 60 - 84 - 54 - 74 },
        { title: "Paid by", width: 84 },
        { title: "Receipt", width: 54, align: "center" },
        { title: "Amount", width: 74, align: "right" },
      ],
      finance.expenses.map((e, i) => [
        String(i + 1),
        dateOnly(e.incurredOn),
        CATEGORY_LABEL[e.category] ?? e.category,
        e.description,
        PAID_BY_LABEL[e.paidBy],
        e.receiptPath ? "Yes" : "Pending",
        formatRupees(e.amountPaise),
      ]),
      { total: ["", "", "", "Total expenses", "", "", formatRupees(s.expensesPaise)] },
    );
  }
  r.paragraph(
    opts.includeReceipts
      ? "The receipts for the expenses above are attached in Annexure A, in the same order."
      : "Receipts for the expenses above are held by CSC and are available on request.",
    { size: 8.5, color: MUTED },
  );

  // 4. Notes -----------------------------------------------------------------
  r.heading("4.", "Notes and Basis of Preparation");
  r.bullets([
    "All amounts are in Indian Rupees (INR). Ticket receipts are the confirmed online payments, each re-checked with the payment gateway before it was counted.",
    finance.feesComplete
      ? "Gateway fees are the actual fees charged by the payment gateway, including the tax on those fees."
      : "The gateway fee total is incomplete because some fee details could not be retrieved, so net and share figures may change once they are available.",
    "Payouts between the three organisations are settled manually. This report records the amounts due; it does not move money.",
    `${ISSUER.taxNote} The report is prepared by ${ISSUER.name}, ${ISSUER.address} (Udyam ${ISSUER.udyam}).`,
  ]);

  // 5. Sign-off --------------------------------------------------------------
  r.ensure(250); // keep the heading, wording and signature boxes on one page
  r.heading("5.", "Review and Sign-off");
  r.paragraph("By signing below, each organisation confirms that it has reviewed the figures in this report and agrees with the amounts shown for settlement.", { gap: 12 });
  r.signatures();

  if (opts.includeReceipts) await appendAnnexure(r, finance.expenses, opts.receiptSource ?? storageReceiptSource);

  r.drawFooters();
  return r.doc.save();
}

// ---------------------------------------------------------------------------
// Annexure A: receipts
// ---------------------------------------------------------------------------

type ReceiptItem =
  | { kind: "none"; expense: ExpenseRow; number: number }
  | { kind: "missing"; expense: ExpenseRow; number: number }
  | { kind: "image"; expense: ExpenseRow; number: number; image: PDFImage }
  | { kind: "pdf"; expense: ExpenseRow; number: number; pages: PDFEmbeddedPage[] };

const storageReceiptSource: ReceiptSource = async (expense) => {
  const admin = createAdminClient();
  const { data, error } = await admin.storage.from("event-receipts").download(expense.receiptPath as string);
  if (error || !data) throw new Error(error?.message ?? "empty download");
  return { bytes: new Uint8Array(await data.arrayBuffer()), mime: expense.receiptMime };
};

async function loadReceipt(r: Report, expense: ExpenseRow, number: number, source: ReceiptSource): Promise<ReceiptItem> {
  if (!expense.receiptPath) return { kind: "none", expense, number };
  try {
    const { bytes, mime } = await source(expense);
    if (mime === "application/pdf") {
      const src = await PDFDocument.load(bytes, { ignoreEncryption: true });
      const pages = await r.doc.embedPdf(src, src.getPageIndices());
      return { kind: "pdf", expense, number, pages };
    }
    const image =
      mime === "image/png"
        ? await r.doc.embedPng(bytes)
        : mime === "image/jpeg"
          ? await r.doc.embedJpg(bytes)
          : await r.doc.embedPng(new Uint8Array(await sharp(Buffer.from(bytes)).png().toBuffer()));
    return { kind: "image", expense, number, image };
  } catch (err) {
    console.warn("[finance] receipt attach failed:", expense.id, err instanceof Error ? err.message : err);
    return { kind: "missing", expense, number };
  }
}

async function appendAnnexure(r: Report, expenses: ExpenseRow[], source: ReceiptSource) {
  if (expenses.length === 0) return;
  const items: ReceiptItem[] = [];
  for (let i = 0; i < expenses.length; i++) items.push(await loadReceipt(r, expenses[i], i + 1, source));
  const attached = items.filter((it) => it.kind === "image" || it.kind === "pdf");
  const total = items.length;

  r.newPage();
  r.page.drawText("ANNEXURE A", { x: M, y: r.y - 8, size: 8, font: r.bold, color: ACCENT });
  r.y -= 22;
  r.page.drawText("Expense Receipts", { x: M, y: r.y - 16, size: 19, font: r.bold, color: INK });
  r.y -= 34;
  r.paragraph(`${attached.length} of ${total} receipts are attached on the following pages, in the same order as the itemised expenses in Section 3. Any receipt marked "Not attached" can be requested from CSC.`, { gap: 12 });
  r.table(
    [
      { title: "No.", width: 28, align: "center" },
      { title: "Description", width: CONTENT_W - 28 - 70 - 84 - 74 - 76 },
      { title: "Category", width: 70 },
      { title: "Paid by", width: 84 },
      { title: "Amount", width: 74, align: "right" },
      { title: "Status", width: 76, align: "center" },
    ],
    items.map((it) => [
      String(it.number),
      it.expense.description,
      CATEGORY_LABEL[it.expense.category] ?? it.expense.category,
      PAID_BY_LABEL[it.expense.paidBy],
      formatRupees(it.expense.amountPaise),
      it.kind === "image" || it.kind === "pdf" ? "Attached" : "Not attached",
    ]),
  );

  for (const it of items) {
    if (it.kind === "none") continue;
    if (it.kind === "missing") {
      receiptHeader(r, it, "", total);
      const h = 70;
      r.page.drawRectangle({ x: M, y: r.y - h, width: CONTENT_W, height: h, color: CLOUD, borderColor: BORDER, borderWidth: 0.6 });
      r.page.drawText("This receipt could not be attached automatically.", { x: M + 18, y: r.y - 28, size: 10, font: r.sans, color: INK });
      r.page.drawText("Please obtain it from CSC and attach it to this report before sharing.", { x: M + 18, y: r.y - 46, size: 9, font: r.sans, color: MUTED });
      continue;
    }
    const sources: Array<{ width: number; height: number; draw: (x: number, y: number, w: number, h: number) => void }> =
      it.kind === "image"
        ? [{ width: it.image.width, height: it.image.height, draw: (x, y, w, h) => r.page.drawImage(it.image, { x, y, width: w, height: h }) }]
        : it.pages.map((p) => ({ width: p.width, height: p.height, draw: (x, y, w, h) => r.page.drawPage(p, { x, y, width: w, height: h }) }));
    sources.forEach((src, idx) => {
      receiptHeader(r, it, sources.length > 1 ? ` (page ${idx + 1} of ${sources.length})` : "", total);
      const maxW = CONTENT_W - 16;
      const maxH = r.y - BOTTOM - 16;
      const scale = Math.min(maxW / src.width, maxH / src.height, 1);
      const w = src.width * scale;
      const h = src.height * scale;
      r.page.drawRectangle({ x: M, y: r.y - h - 16, width: CONTENT_W, height: h + 16, borderColor: BORDER, borderWidth: 0.8, color: WHITE });
      src.draw(M + (CONTENT_W - w) / 2, r.y - h - 8, w, h);
    });
  }
}

/** Starts a receipt page: letterhead, then a title and a one-line summary of the expense. */
function receiptHeader(r: Report, it: ReceiptItem, suffix: string, total: number) {
  r.newPage();
  r.page.drawText(ascii(`ANNEXURE A  |  RECEIPT ${it.number} OF ${total}${suffix.toUpperCase()}`), { x: M, y: r.y - 8, size: 7.5, font: r.bold, color: ACCENT });
  r.y -= 20;
  const titleLines = r.wrap(it.expense.description, r.sans, 13, CONTENT_W);
  const title = titleLines.length > 1 ? `${titleLines[0].slice(0, -3).trimEnd()}...` : (titleLines[0] ?? "");
  r.page.drawText(title, { x: M, y: r.y - 13, size: 13, font: r.sans, color: INK });
  r.y -= 22;
  const meta = `${formatRupees(it.expense.amountPaise)}  |  ${CATEGORY_LABEL[it.expense.category] ?? it.expense.category}  |  Paid by ${PAID_BY_LABEL[it.expense.paidBy]}  |  ${dateOnly(it.expense.incurredOn)}`;
  r.page.drawText(meta, { x: M, y: r.y - 9, size: 9, font: r.sans, color: MUTED });
  r.y -= 26;
}
