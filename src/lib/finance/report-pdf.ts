import "server-only";
import sharp from "sharp";
import { PDFDocument, type Color, type PDFEmbeddedPage, type PDFImage } from "pdf-lib";
import { createAdminClient } from "@/lib/supabase/admin";
import { PARTNER_NAMES, PARTNER_KEYS, type PaidBy } from "@/lib/finance/event-finance";
import { ISSUER } from "@/lib/finance/issuer";
import { minorUnitsToIndianRupeesWords } from "@/lib/finance/money-words";
import { Canvas, embedLogo, fit, hex, inr, longDate, newPdf, shortDate, widthOf, wrap, type DocFonts } from "@/lib/finance/pdf-kit";
import type { EventFinance, ExpenseRow } from "@/lib/finance/event-report";

/**
 * Final financial report PDF, with or without the expense receipts attached.
 *
 * The layout follows the two supplied reference quotations exactly (A4, Poppins, a bar across the top, a title
 * block with the brand at top right, two party boxes, an event band, a ruled table, a boxed total, a boxed
 * schedule, numbered conditions, and a footer with "Page X of Y"):
 *   - the plain report uses the navy and blue quotation colours;
 *   - the report with receipts uses the black and white quotation.
 * Only the logo (now the CSC Circle seal) and the wording are ours.
 */

interface Theme {
  ink: Color;
  accent: Color;
  accent2: Color;
  text: Color;
  muted: Color;
  border: Color;
  box: Color;
  band: Color;
  header: Color;
  rowA: Color;
  rowB: Color;
  totalFill: Color;
  totalStroke: Color;
  panel: Color;
  grey: boolean;
}

const THEMES: Record<"blue" | "mono", Theme> = {
  blue: {
    ink: hex("#0B2545"), accent: hex("#1463BF"), accent2: hex("#1FA8A1"), text: hex("#334052"), muted: hex("#738094"),
    border: hex("#D9E0EB"), box: hex("#FBFCFF"), band: hex("#F2F6FB"), header: hex("#F5F9FC"), rowA: hex("#FFFFFF"),
    rowB: hex("#FCFEFF"), totalFill: hex("#F0F7FF"), totalStroke: hex("#1463BF"), panel: hex("#F9FBFE"), grey: false,
  },
  mono: {
    ink: hex("#000000"), accent: hex("#000000"), accent2: hex("#595959"), text: hex("#262626"), muted: hex("#595959"),
    border: hex("#D1D1D1"), box: hex("#F7F7F7"), band: hex("#F2F2F2"), header: hex("#F2F2F2"), rowA: hex("#FFFFFF"),
    rowB: hex("#F7F7F7"), totalFill: hex("#F5F5F5"), totalStroke: hex("#000000"), panel: hex("#F7F7F7"), grey: true,
  },
};

const W = 595.28;
const H = 841.89;
const L = 40;
const CW = W - L * 2; // 515.28
const R = L + CW; // 555.28
const BOTTOM = 770;
/** A deduction shown with a minus sign, but never "-₹0.00". */
const less = (paise: number) => (paise === 0 ? inr(0) : `-${inr(paise)}`);
const NEXT_PAGE_Y = 100;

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

class Report {
  readonly pages: Canvas[] = [];
  c!: Canvas;
  y = 0;

  private constructor(
    readonly doc: PDFDocument,
    readonly f: DocFonts,
    readonly t: Theme,
    private readonly logo: PDFImage | null,
    private readonly docTitle: string,
    private readonly ref: string,
  ) {}

  static async create(docTitle: string, ref: string, theme: "blue" | "mono") {
    const { doc, fonts } = await newPdf("poppins");
    const t = THEMES[theme];
    const logo = await embedLogo(doc, t.grey);
    const r = new Report(doc, fonts, t, logo, docTitle, ref);
    r.newPage(true);
    return r;
  }

  // -- page frame -------------------------------------------------------------------------------------------

  newPage(first = false) {
    const page = this.doc.addPage([W, H]);
    this.c = new Canvas(page, H);
    this.pages.push(this.c);
    const { t, f, c } = this;
    c.rect(L, 39, CW, 3, { fill: t.ink });

    if (first) {
      let size = 20;
      while (size > 14 && widthOf(this.docTitle, f.strong, size) > 322) size -= 0.5;
      c.text(this.docTitle, L, 72, { font: f.strong, size, color: t.ink });
      c.text(`REF: ${this.ref} · Version 1`, L, 86, { font: f.medium, size: 9, color: t.accent });
      c.text("COIMBATORE STARTUP", 389.3, 72, { font: f.strong, size: 10, color: t.ink });
      c.text("COMMUNITY", 389.3, 83, { font: f.medium, size: 8, color: t.accent2 });
      if (this.logo) c.image(this.logo, 519.28, 54, 36, 36);
      this.y = 104;
      return;
    }
    c.text(this.docTitle, L, 62, { font: f.strong, size: 9, color: t.ink });
    c.text(`REF: ${this.ref}`, L, 74, { font: f.medium, size: 7.5, color: t.accent });
    c.textRight("COIMBATORE STARTUP COMMUNITY", R - 28, 62, { font: f.strong, size: 7.5, color: t.ink });
    if (this.logo) c.image(this.logo, R - 22, 48, 22, 22);
    this.y = NEXT_PAGE_Y;
  }

  ensure(height: number) {
    if (this.y + height > BOTTOM) this.newPage();
  }

  drawFooters() {
    const total = this.pages.length;
    const { t, f } = this;
    const left = `Coimbatore Startup Community · ${this.docTitle} · ${this.ref} · Powered by Logic Intelligence Technologies · MSME Udyam: ${ISSUER.udyam}`;
    this.pages.forEach((c, i) => {
      c.rect(L, 783.4, CW, 0.5, { fill: t.border });
      const pageText = `Page ${i + 1} of ${total}`;
      const room = CW - widthOf(pageText, f.medium, 6.8) - 16;
      c.text(fit(left, f.regular, 6.8, room), L, 795.9, { font: f.regular, size: 6.8, color: t.muted });
      c.textRight(pageText, R, 795.9, { font: f.medium, size: 6.8, color: t.text });
    });
  }

  // -- blocks -----------------------------------------------------------------------------------------------

  partyBoxes(
    left: { label: string; name: string; lines: string[] },
    right: { label: string; name: string; lines: string[] },
  ) {
    const { c, t, f } = this;
    this.ensure(75);
    const draw = (x: number, w: number, box: typeof left, labelColor: Color) => {
      c.rect(x, this.y, w, 75, { fill: t.box, stroke: t.border, strokeWidth: 0.8 });
      c.text(box.label, x + 12, this.y + 16, { font: f.strong, size: 7.5, color: labelColor });
      c.text(fit(box.name, f.strong, 9.5, w - 24), x + 12, this.y + 30, { font: f.strong, size: 9.5, color: t.ink });
      box.lines.slice(0, 3).forEach((line, i) => {
        c.text(fit(line, f.regular, 7.5, w - 24), x + 12, this.y + 44 + i * 12, { font: f.regular, size: 7.5, color: t.text });
      });
    };
    draw(L, 252.6, left, t.accent);
    draw(302.6, 252.68, right, t.accent2);
    this.y += 75 + 18;
  }

  eventBand(label: string, title: string, meta: string) {
    const { c, t, f } = this;
    this.ensure(42);
    c.rect(L, this.y, CW, 42, { fill: t.band, stroke: t.border, strokeWidth: 0.5 });
    c.text(label, L + 12, this.y + 18, { font: f.strong, size: 7.5, color: t.muted });
    const x = L + 12 + widthOf(label, f.strong, 7.5) + 8;
    c.text(fit(title, f.strong, 9.5, R - 12 - x), x, this.y + 18, { font: f.strong, size: 9.5, color: t.ink });
    c.text(fit(meta, f.regular, 8, CW - 24), L + 12, this.y + 32, { font: f.regular, size: 8, color: t.text });
    this.y += 42 + 12;
  }

  notice(text: string) {
    const { c, t, f } = this;
    const lines = wrap(text, f.regular, 8, CW - 24);
    const h = 26 + lines.length * 11;
    this.ensure(h);
    c.rect(L, this.y, CW, h, { fill: t.band, stroke: t.accent, strokeWidth: 1 });
    c.text("PLEASE CHECK BEFORE SHARING", L + 12, this.y + 16, { font: f.strong, size: 7.5, color: t.accent });
    lines.forEach((line, i) => c.text(line, L + 12, this.y + 29 + i * 11, { font: f.regular, size: 8, color: t.text }));
    this.y += h + 12;
  }

  sectionTitle(title: string) {
    this.ensure(14 + 22 + 30);
    this.c.text(title, L, this.y + 12, { font: this.f.strong, size: 9.5, color: this.t.ink });
    this.y += 24;
  }

  paragraph(text: string, o: { size?: number; color?: Color; gap?: number } = {}) {
    const size = o.size ?? 8;
    const lines = wrap(text, this.f.regular, size, CW);
    for (const line of lines) {
      this.ensure(size + 5);
      this.c.text(line, L, this.y + size, { font: this.f.regular, size, color: o.color ?? this.t.text });
      this.y += size + 4;
    }
    this.y += o.gap ?? 8;
  }

  /** The ruled table of the reference quotation: a header band, then rows with a bold title and grey detail lines. */
  table(
    cols: { title: string; right: number; center?: boolean }[],
    mainTitle: string,
    mainWidth: number,
    rows: { no: string; title: string; sub?: string; cells: string[]; strong?: boolean }[],
  ) {
    const { t, f } = this;
    const header = () => {
      const c = this.c;
      c.rect(L, this.y, CW, 22, { fill: t.header, stroke: t.border, strokeWidth: 0.5 });
      c.text("#", L + 10, this.y + 15, { font: f.strong, size: 8, color: t.text });
      c.text(mainTitle, L + 40, this.y + 15, { font: f.strong, size: 8, color: t.text });
      for (const col of cols) {
        const draw = col.center ? c.textCenter.bind(c) : c.textRight.bind(c);
        draw(col.title, col.right, this.y + 15, { font: f.strong, size: 8, color: t.text });
      }
      this.y += 22;
    };
    this.ensure(22 + 40);
    header();
    rows.forEach((row, i) => {
      const titleLines = wrap(row.title, f.strong, 8.5, mainWidth).slice(0, 3);
      const subLines = row.sub ? wrap(row.sub, f.regular, 7.5, mainWidth).slice(0, 3) : [];
      const h = Math.max(28, 12 + titleLines.length * 11 + subLines.length * 10 + 8);
      if (this.y + h > BOTTOM) {
        this.newPage();
        header();
      }
      const c = this.c;
      c.rect(L, this.y, CW, h, { fill: i % 2 === 0 ? t.rowA : t.rowB, stroke: t.border, strokeWidth: 0.4 });
      c.text(row.no, L + 10, this.y + 16, { font: f.strong, size: 8.5, color: t.ink });
      titleLines.forEach((line, k) => c.text(line, L + 40, this.y + 16 + k * 11, { font: f.strong, size: 8.5, color: t.ink }));
      subLines.forEach((line, k) => c.text(line, L + 40, this.y + 16 + titleLines.length * 11 - 1 + k * 10, { font: f.regular, size: 7.5, color: t.text }));
      cols.forEach((col, k) => {
        const text = row.cells[k] ?? "";
        const style = { font: k === cols.length - 1 ? f.strong : f.medium, size: k === cols.length - 1 ? 8.5 : 8, color: k === cols.length - 1 ? t.ink : t.text };
        if (col.center) c.textCenter(text, col.right, this.y + 16, style);
        else c.textRight(text, col.right, this.y + 16, style);
      });
      this.y += h;
    });
    this.y += 8;
  }

  /** Right-hand totals: small grey lines, then the boxed total and, optionally, the amount in words. */
  totals(lines: { label: string; value: string; muted?: boolean }[], total?: { label: string; value: string; words?: string }) {
    const { c, t, f } = this;
    const need = lines.length * 15 + (total ? 26 + 14 + 20 : 0);
    this.ensure(need);
    lines.forEach((line) => {
      const style = { font: line.muted ? f.regular : f.regular, size: line.muted ? 8 : 8.5, color: line.muted ? t.muted : t.text };
      c.text(line.label, 315.3, this.y + 11, style);
      c.textRight(line.value, R - 12, this.y + 11, { font: line.muted ? f.regular : f.medium, size: line.muted ? 8 : 8.5, color: line.muted ? t.muted : t.ink });
      this.y += 15;
    });
    if (total) {
      this.y += 8;
      c.rect(307.3, this.y, 248, 26, { fill: t.totalFill, stroke: t.totalStroke, strokeWidth: 1 });
      c.text(total.label, 315.3, this.y + 18, { font: f.strong, size: 9.5, color: t.ink });
      c.textRight(total.value, R - 12, this.y + 18, { font: f.strong, size: 11, color: t.accent });
      this.y += 26;
      if (total.words) {
        c.text(fit(`Amount in words: ${total.words}`, f.medium, 7.5, 248), 307.3, this.y + 12, { font: f.medium, size: 7.5, color: t.text });
        this.y += 20;
      }
    }
    this.y += 14;
  }

  /** The boxed schedule of the reference quotation, used here for the equal three-way settlement. */
  panel(title: string, rows: { label: string; value: string; note?: string }[]) {
    const { c, t, f } = this;
    const h = 28 + rows.length * 26 + 4;
    this.ensure(h);
    c.rect(L, this.y, CW, h, { fill: t.panel, stroke: t.border, strokeWidth: 0.8 });
    c.text(title, L + 12, this.y + 16, { font: f.strong, size: 8.5, color: t.ink });
    rows.forEach((row, i) => {
      const base = this.y + 32 + i * 26;
      c.text(fit(`${row.label}:`, f.strong, 8, 330), L + 12, base, { font: f.strong, size: 8, color: t.text });
      c.textRight(row.value, R - 14, base, { font: f.strong, size: 8.5, color: t.ink });
      if (row.note) c.text(fit(row.note, f.regular, 7.5, 400), L + 12, base + 11, { font: f.regular, size: 7.5, color: t.muted });
    });
    this.y += h + 18;
  }

  /** "COMMERCIAL CONDITIONS" style numbered list of small print. */
  conditions(title: string, items: string[]) {
    const { c, t, f } = this;
    this.ensure(14 + 26);
    c.text(title, L, this.y + 10, { font: f.strong, size: 8.5, color: t.ink });
    this.y += 20;
    items.forEach((item, i) => {
      const lines = wrap(`${i + 1}. ${item}`, f.regular, 7, CW);
      lines.forEach((line, k) => {
        this.ensure(12);
        c.text(k === 0 ? line : `    ${line}`, L, this.y + 7, { font: f.regular, size: 7, color: t.text });
        this.y += 10;
      });
      this.y += 2;
    });
    this.y += 10;
  }

  signatures() {
    const { c, t, f } = this;
    const gap = 10;
    const w = (CW - gap * 2) / 3;
    const h = 120;
    this.ensure(h + 10);
    PARTNER_KEYS.forEach((key, i) => {
      const x = L + i * (w + gap);
      c.rect(x, this.y, w, h, { fill: t.panel, stroke: t.border, strokeWidth: 0.8 });
      wrap(PARTNER_NAMES[key], f.strong, 8, w - 20)
        .slice(0, 2)
        .forEach((line, k) => c.text(line, x + 10, this.y + 17 + k * 11, { font: f.strong, size: 8, color: t.ink }));
      c.line(x + 10, this.y + 76, x + w - 10, this.y + 76, t.muted, 0.6);
      c.text("Authorised signatory", x + 10, this.y + 87, { font: f.regular, size: 7, color: t.muted });
      c.line(x + 10, this.y + 106, x + w - 10, this.y + 106, t.muted, 0.6);
      c.text("Name and date", x + 10, this.y + 116, { font: f.regular, size: 7, color: t.muted });
    });
    this.y += h + 12;
  }
}

// ---------------------------------------------------------------------------
// The report
// ---------------------------------------------------------------------------

/** Supplies the bytes of an expense receipt. The default reads the private storage bucket. */
export type ReceiptSource = (expense: ExpenseRow) => Promise<{ bytes: Uint8Array; mime: string | null }>;

export async function buildFinancialReportPdf(
  finance: EventFinance,
  opts: { includeReceipts: boolean; receiptSource?: ReceiptSource },
): Promise<Uint8Array> {
  const s = finance.summary;
  const ref = `FIN-${finance.event.id.replace(/[^0-9a-z]/gi, "").slice(0, 8).toUpperCase()}`;
  const r = await Report.create(opts.includeReceipts ? "FINANCIAL REPORT WITH RECEIPTS" : "FINANCIAL REPORT", ref, opts.includeReceipts ? "mono" : "blue");

  r.partyBoxes(
    { label: "PREPARED FOR", name: "Event partners", lines: Object.values(PARTNER_NAMES) },
    {
      label: "ISSUED BY",
      name: "COIMBATORE STARTUP COMMUNITY",
      lines: [`Platform: ${ISSUER.name}`, `MSME / Udyam: ${ISSUER.udyam}`, "Eachanari, Coimbatore, Tamil Nadu 641021, India"],
    },
  );
  r.eventBand(
    "EVENT:",
    finance.event.title,
    `Event Date: ${shortDate(finance.event.startsAt)}   |   Venue: ${finance.event.venue ?? "To be announced"}   |   Report Date: ${longDate(new Date())}`,
  );

  if (finance.warnings.length > 0) r.notice(finance.warnings.join(" "));

  // 1. Income and expenditure -----------------------------------------------------------------------------------
  r.sectionTitle("INCOME & EXPENDITURE STATEMENT");
  r.table(
    [{ title: "AMOUNT (INR)", right: R - 10 }],
    "PARTICULARS",
    330,
    [
      { no: "1", title: "Ticket receipts (gross)", sub: `${finance.paymentCount} confirmed registrations, ${finance.attendeeCount} attendees`, cells: [inr(s.grossPaise)] },
      { no: "2", title: "Less: refunds", sub: "Refunds returned to attendees", cells: [less(s.refundedPaise)] },
      {
        no: "3",
        title: "Less: payment gateway fees and tax on fees",
        sub: finance.feesComplete ? "Actual fees charged by the payment gateway, including the tax on those fees" : "Incomplete: some fee details could not be retrieved, see the notes",
        cells: [less(s.gatewayFeePaise)],
      },
      { no: "4", title: "Less: event expenses", sub: "Itemised in the next section", cells: [less(s.expensesPaise)] },
    ],
  );
  r.totals(
    [
      { label: "Collected (A):", value: inr(s.collectedPaise) },
      { label: "Total deductions:", value: inr(s.gatewayFeePaise + s.expensesPaise) },
      { label: "Tax Treatment:", value: "Exempt / MSME Threshold", muted: true },
    ],
    { label: "NET TO SHARE (B):", value: inr(s.netPaise), words: minorUnitsToIndianRupeesWords(s.netPaise) },
  );

  // 2. Equal three-way settlement ---------------------------------------------------------------------------------
  r.panel(
    "EQUAL THREE-WAY SETTLEMENT (ONE THIRD EACH)",
    s.partners.map((p) => ({
      label: p.name,
      value: inr(p.payoutPaise),
      note: `Equal share ${inr(p.sharePaise)} + expenses advanced ${inr(p.advancedPaise)}`,
    })),
  );
  if (s.expensesPaidByOtherPaise > 0) {
    r.paragraph(`Expenses paid by others and not reimbursed through this split: ${inr(s.expensesPaidByOtherPaise)}.`, { size: 7.5, color: r.t.muted });
  }

  // 3. Itemised expenses --------------------------------------------------------------------------------------------
  r.sectionTitle("ITEMISED EVENT EXPENSES");
  if (finance.expenses.length === 0) {
    r.paragraph("No expenses were recorded for this event.", { color: r.t.muted });
  } else {
    r.table(
      [
        { title: "RECEIPT", right: 440, center: true },
        { title: "AMOUNT (INR)", right: R - 10 },
      ],
      "DESCRIPTION",
      300,
      finance.expenses.map((e, i) => ({
        no: String(i + 1),
        title: e.description,
        sub: `${CATEGORY_LABEL[e.category] ?? e.category}  |  Paid by ${PAID_BY_LABEL[e.paidBy]}  |  ${shortDate(e.incurredOn)}`,
        cells: [e.receiptPath ? "Attached" : "Pending", inr(e.amountPaise)],
      })),
    );
    r.totals([], { label: "TOTAL EXPENSES:", value: inr(s.expensesPaise) });
  }

  // 4. Notes ---------------------------------------------------------------------------------------------------------
  r.conditions("NOTES & BASIS OF PREPARATION", [
    "All amounts are in Indian Rupees (INR). Ticket receipts are the confirmed online payments, each re-checked with the payment gateway before it was counted.",
    finance.feesComplete
      ? "Gateway fees are the actual fees charged by the payment gateway, including the tax on those fees."
      : "The gateway fee total is incomplete because some fee details could not be retrieved, so the net and share figures may change once they are available.",
    "Payouts between the three organisations are settled manually. This report records the amounts due; it does not move money.",
    opts.includeReceipts
      ? "The receipts for the expenses above are attached in Annexure A, in the same order."
      : "Receipts for the expenses above are held by CSC and are available on request.",
    `${ISSUER.taxNote} This report is prepared with ${ISSUER.name}, ${ISSUER.address} (Udyam ${ISSUER.udyam}).`,
  ]);

  // 5. Sign-off ------------------------------------------------------------------------------------------------------
  r.ensure(14 + 40 + 130);
  r.sectionTitle("REVIEW & SIGN-OFF");
  r.paragraph("By signing below, each organisation confirms that it has reviewed the figures in this report and agrees with the amounts shown for settlement.", { gap: 10 });
  r.signatures();

  if (opts.includeReceipts) await appendAnnexure(r, finance.expenses, opts.receiptSource ?? storageReceiptSource);

  r.drawFooters();
  r.doc.setTitle(`${r.t === THEMES.mono ? "Financial Report with Receipts" : "Financial Report"} ${ref}`);
  r.doc.setAuthor("Coimbatore Startup Community");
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
  r.sectionTitle("ANNEXURE A: EXPENSE RECEIPTS");
  r.paragraph(
    `${attached.length} of ${total} receipts are attached on the following pages, in the same order as the itemised expenses. A receipt marked "Not attached" can be requested from CSC.`,
    { gap: 10 },
  );
  r.table(
    [
      { title: "STATUS", right: 440, center: true },
      { title: "AMOUNT (INR)", right: R - 10 },
    ],
    "EXPENSE",
    300,
    items.map((it) => ({
      no: String(it.number),
      title: it.expense.description,
      sub: `${CATEGORY_LABEL[it.expense.category] ?? it.expense.category}  |  Paid by ${PAID_BY_LABEL[it.expense.paidBy]}`,
      cells: [it.kind === "image" || it.kind === "pdf" ? "Attached" : "Not attached", inr(it.expense.amountPaise)],
    })),
  );

  for (const it of items) {
    if (it.kind === "none") continue;
    if (it.kind === "missing") {
      receiptPage(r, it, "", total);
      const h = 70;
      r.c.rect(L, r.y, CW, h, { fill: r.t.panel, stroke: r.t.border, strokeWidth: 0.8 });
      r.c.text("This receipt could not be attached automatically.", L + 18, r.y + 28, { font: r.f.medium, size: 9, color: r.t.ink });
      r.c.text("Please obtain it from CSC and attach it to this report before sharing.", L + 18, r.y + 46, { font: r.f.regular, size: 8, color: r.t.muted });
      continue;
    }
    const sources: Array<{ width: number; height: number; draw: (x: number, y: number, w: number, h: number) => void }> =
      it.kind === "image"
        ? [{ width: it.image.width, height: it.image.height, draw: (x, y, w, h) => r.c.image(it.image, x, y, w, h) }]
        : it.pages.map((p) => ({
            width: p.width,
            height: p.height,
            draw: (x, y, w, h) => r.c.page.drawPage(p, { x, y: H - y - h, width: w, height: h }),
          }));
    sources.forEach((src, idx) => {
      receiptPage(r, it, sources.length > 1 ? ` (page ${idx + 1} of ${sources.length})` : "", total);
      const frameH = BOTTOM - r.y;
      const maxW = CW - 16;
      const maxH = frameH - 16;
      const scale = Math.min(maxW / src.width, maxH / src.height, 1);
      const w = src.width * scale;
      const h = src.height * scale;
      r.c.rect(L, r.y, CW, h + 16, { fill: hex("#FFFFFF"), stroke: r.t.border, strokeWidth: 0.8 });
      src.draw(L + (CW - w) / 2, r.y + 8, w, h);
    });
  }
}

/** Starts a receipt page: the page frame, then a band naming the expense, ready for the receipt below it. */
function receiptPage(r: Report, it: ReceiptItem, suffix: string, total: number) {
  r.newPage();
  r.eventBand(
    `RECEIPT ${it.number} OF ${total}${suffix.toUpperCase()}:`,
    it.expense.description,
    `${inr(it.expense.amountPaise)}   |   ${CATEGORY_LABEL[it.expense.category] ?? it.expense.category}   |   Paid by ${PAID_BY_LABEL[it.expense.paidBy]}   |   ${shortDate(it.expense.incurredOn)}`,
  );
}

