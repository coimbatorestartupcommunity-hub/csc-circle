import "server-only";
import { readFile } from "node:fs/promises";
import path from "node:path";
import fontkit from "@pdf-lib/fontkit";
import sharp from "sharp";
import { PDFDocument, degrees, setCharacterSpacing, type Color, type PDFEmbeddedPage, type PDFFont, type PDFImage } from "pdf-lib";
import { createAdminClient } from "@/lib/supabase/admin";
import { EXPENSE_CATEGORIES, type PartnerSettlement } from "@/lib/finance/event-finance";
import { ISSUER } from "@/lib/finance/issuer";
import { minorUnitsToIndianRupeesWords } from "@/lib/finance/money-words";
import { Canvas, clean, embedDocFont, fullDate, hex, inr, shortDate, widthOf, wrap } from "@/lib/finance/pdf-kit";
import type { EventFinance, ExpenseRow, PaymentRow } from "@/lib/finance/event-report";

/**
 * Final financial report PDF. The version with receipts adds Annexure A, the details of every confirmed payment, and
 * Annexure B, the expense receipts on file.
 *
 * Both versions use the approved report design: A4, partner logos at the top left, the Technology Partner logo at the
 * top right, a centred title, two party boxes, the event band, four key figures, the income and expenditure
 * statement, the equal settlement, the itemised expenses, the advance reconciliation, notes, and the sign-off boxes.
 * Every distance below was measured from the approved PDF, in points from the top left of the page.
 */

const W = 594.96;
const H = 841.92;
const L = 42.75;
const R = 552.75;
const CW = R - L;
const TOP = 100.5;
const BOTTOM = 776;

const NAVY = hex("#0b2a5b");
const INK = hex("#1b2433");
const MUTED = hex("#6b7686");
const GREY = hex("#4a5568");
const RED = hex("#b3261e");
const WHITE = hex("#ffffff");
const BAND = hex("#f3f5fa");
const BOX = hex("#fafbfd");
const EDGE = hex("#e1e5ee");
const EDGE_STRONG = hex("#cfd5e1");
const ROW_LINE = hex("#e8ebf2");
const LOGO_RING = hex("#d9dee8");

interface Fonts {
  regular: PDFFont;
  semi: PDFFont;
  bold: PDFFont;
  title: PDFFont;
  brand: PDFFont;
  brandSemi: PDFFont;
}

interface Style {
  font: PDFFont;
  size: number;
  color: Color;
  /** Extra space after every letter. */
  spacing?: number;
  slant?: boolean;
}

interface Logo {
  image: PDFImage | null;
  initials: string;
}

interface Row {
  no?: string;
  logo?: Logo;
  title: string;
  sub?: string;
  /** Middle column, e.g. where the money came from. */
  mid?: string;
  amount: string;
  kind?: "plain" | "total" | "net";
  boldTitle?: boolean;
  boldAmount?: boolean;
  negative?: boolean;
  pill?: { text: string; good: boolean };
}

interface TableLayout {
  /** Left edge of the title column. */
  titleX: number;
  /** Right edge the title may use. */
  titleRight: number;
  midX?: number;
  midRight?: number;
  heads: { number?: boolean; title: string; mid?: string; amount: string };
}

const TITLE_LINE = 11.42;
const SUB_LINE = 9.24;

function spacedWidth(text: string, s: Style): number {
  return widthOf(text, s.font, s.size) + (s.spacing ?? 0) * [...clean(text, s.font)].length;
}

function dateAndTime(iso: string): string {
  const time = new Date(iso).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", hour12: true, timeZone: "Asia/Kolkata" });
  return `${shortDate(iso)}, ${time.toUpperCase()}`;
}

/** Bookings store Indian numbers with and without the country code; the report shows them all the same way. */
function readablePhone(raw: string): string {
  const digits = raw.replace(/\D/g, "");
  const local = digits.length === 12 && digits.startsWith("91") ? digits.slice(2) : digits;
  return local.length === 10 ? `+91 ${local.slice(0, 5)} ${local.slice(5)}` : raw;
}

function minus(paise: number): string {
  return paise > 0 ? `-${inr(paise)}` : inr(Math.abs(paise));
}

function plural(count: number, word: string): string {
  return `${count} ${word}${count === 1 ? "" : "s"}`;
}

const SHARE_WORDS: Record<number, { way: string; fraction: string; heading: string; count: string }> = {
  2: { way: "Two", fraction: "one-half", heading: "One Half", count: "two" },
  3: { way: "Three", fraction: "one-third", heading: "One Third", count: "three" },
  4: { way: "Four", fraction: "one-quarter", heading: "One Quarter", count: "four" },
  5: { way: "Five", fraction: "one-fifth", heading: "One Fifth", count: "five" },
  6: { way: "Six", fraction: "one-sixth", heading: "One Sixth", count: "six" },
};

class Report {
  c!: Canvas;
  y = TOP;
  readonly pages: Canvas[] = [];

  constructor(
    readonly doc: PDFDocument,
    readonly f: Fonts,
    readonly partnerLogos: Logo[],
    readonly lit: Logo,
  ) {
    this.newPage();
  }

  newPage() {
    this.c = new Canvas(this.doc.addPage([W, H]), H);
    this.pages.push(this.c);
    this.partnerLogos.forEach((logo, i) => this.logo(logo, 43.1 + i * 52.15, 40.1, 44.4));
    this.logo(this.lit, 469.9, 40.1, 47.2);
    this.centred("TECHNOLOGY PARTNER", 493.2, 98.2, { font: this.f.brandSemi, size: 6.375, color: NAVY, spacing: 1.65 });
    this.y = TOP;
  }

  ensure(height: number) {
    if (this.y + height > BOTTOM) this.newPage();
  }

  text(str: string, x: number, y: number, s: Style) {
    const page = this.c.page;
    if (s.spacing) page.pushOperators(setCharacterSpacing(s.spacing));
    page.drawText(clean(str, s.font), {
      x, y: H - y, size: s.size, font: s.font, color: s.color, ...(s.slant ? { ySkew: degrees(12) } : {}),
    });
    if (s.spacing) page.pushOperators(setCharacterSpacing(0));
  }

  right(str: string, xRight: number, y: number, s: Style) {
    this.text(str, xRight - spacedWidth(str, s), y, s);
  }

  centred(str: string, x: number, y: number, s: Style) {
    this.text(str, x - spacedWidth(str, s) / 2, y, s);
  }

  /** A rounded box. `corners` limits the rounding to the top corners. */
  box(x: number, y: number, w: number, h: number, o: { fill?: Color; stroke?: Color; radius?: number; topOnly?: boolean }) {
    const r = o.radius ?? 5.7;
    const b = o.topOnly ? 0 : r;
    const d = `M ${r} 0 H ${w - r} Q ${w} 0 ${w} ${r} V ${h - b} Q ${w} ${h} ${w - b} ${h} H ${b} Q 0 ${h} 0 ${h - b} V ${r} Q 0 0 ${r} 0 Z`;
    this.c.page.drawSvgPath(d, { x, y: H - y, color: o.fill, borderColor: o.stroke, borderWidth: o.stroke ? 0.75 : 0 });
  }

  logo(logo: Logo, x: number, y: number, size: number) {
    if (logo.image) this.c.image(logo.image, x + 0.4, y + 0.4, size - 0.8, size - 0.8);
    this.c.page.drawCircle({
      x: x + size / 2, y: H - y - size / 2, size: size / 2, borderColor: LOGO_RING, borderWidth: 0.75, ...(logo.image ? {} : { color: BAND }),
    });
    if (!logo.image) {
      const fs = size * 0.3;
      this.centred(logo.initials, x + size / 2, y + size / 2 + fs * 0.36, { font: this.f.title, size: fs, color: NAVY });
    }
  }

  /** Section heading with its navy rule. Starts a new page when `keep` points of content would not fit below it. */
  heading(title: string, keep: number) {
    const style: Style = { font: this.f.title, size: 8.625, color: NAVY, spacing: 0.9 };
    const lines = this.wrapSpaced(title.toUpperCase(), style, CW);
    if (this.y + 35 + (lines.length - 1) * 12.5 + keep > BOTTOM) this.newPage();
    this.y += this.y === TOP ? 9 : 14.3;
    lines.forEach((line, i) => this.text(line, L, this.y + 9 + i * 12.5, style));
    this.y += 14.3 + (lines.length - 1) * 12.5;
    this.c.rect(L, this.y, CW, 1.5, { fill: NAVY });
    this.y += 6;
  }

  private wrapSpaced(text: string, s: Style, max: number): string[] {
    const lines: string[] = [];
    let line = "";
    for (const word of text.split(" ")) {
      const next = line ? `${line} ${word}` : word;
      if (line && spacedWidth(next, s) > max) {
        lines.push(line);
        line = word;
      } else line = next;
    }
    return [...lines, line];
  }

  private tableHead(t: TableLayout) {
    const s: Style = { font: this.f.bold, size: 5.625, color: MUTED, spacing: 0.825 };
    this.c.rect(L, this.y, CW, 15, { fill: BAND });
    this.c.rect(L, this.y + 14.25, CW, 0.75, { fill: ROW_LINE });
    if (t.heads.number) this.text("#", 47.25, this.y + 8.3, s);
    this.text(t.heads.title.toUpperCase(), t.titleX, this.y + 8.3, s);
    if (t.heads.mid && t.midX) this.text(t.heads.mid.toUpperCase(), t.midX, this.y + 8.3, s);
    this.right(t.heads.amount.toUpperCase(), 548.25, this.y + 8.3, s);
    this.y += 15;
  }

  table(t: TableLayout, rows: Row[]) {
    this.tableHead(t);
    for (const row of rows) {
      const net = row.kind === "net";
      const total = row.kind === "total";
      const strong = net || total || row.boldTitle !== false;
      const titleFont = strong ? this.f.bold : this.f.regular;
      const size = net ? 9 : 7.875;
      const lineH = net ? 13.05 : TITLE_LINE;
      const titles = wrap(row.title, titleFont, size, t.titleRight - t.titleX - (row.pill ? 50 : 0));
      const subs = row.sub ? wrap(row.sub, this.f.regular, 6.375, t.titleRight - t.titleX) : [];
      const mids = row.mid && t.midX && t.midRight ? wrap(row.mid, this.f.regular, 7.875, t.midRight - t.midX) : [];
      const text = Math.max(titles.length * lineH + subs.length * SUB_LINE, mids.length * TITLE_LINE, row.logo ? 25.5 : 0);
      const h = text + (total ? 6.6 : net ? 6 : 6.7);
      if (this.y + h > BOTTOM) {
        this.newPage();
        this.y += 8.5;
        this.tableHead(t);
      }
      const top = this.y;
      if (net) this.c.rect(L, top, CW, h, { fill: NAVY });
      else {
        if (total) this.c.rect(L, top, CW, h, { fill: BAND });
        this.c.rect(L, top + h - 0.75, CW, 0.75, { fill: ROW_LINE });
      }
      const base = top + (net ? 12.8 : 11.2);
      const color = net ? WHITE : INK;
      if (row.no) this.text(row.no, 47.25, base, { font: this.f.regular, size: 7.875, color: MUTED });
      if (row.logo) this.logo(row.logo, 47.6, top + 3.4, 24.8);
      titles.forEach((line, i) => this.text(line, t.titleX, base + i * lineH, { font: titleFont, size, color }));
      if (row.pill) {
        const x = t.titleX + widthOf(titles[titles.length - 1], titleFont, size) + 3.5;
        const y = base + (titles.length - 1) * lineH;
        const w = widthOf(row.pill.text, this.f.bold, 6) + 12;
        this.box(x, y - 7.2, w, 10.2, { fill: hex(row.pill.good ? "#e6f4ea" : "#fdf1dc"), radius: 5 });
        this.text(row.pill.text, x + 6, y - 0.1, { font: this.f.bold, size: 6, color: hex(row.pill.good ? "#1e7d3a" : "#8a5a00") });
      }
      subs.forEach((line, i) =>
        this.text(line, t.titleX, base + (titles.length - 1) * lineH + (net ? 10.4 : 9.7) + i * 9, {
          font: this.f.regular, size: 6.375, color: net ? hex("#c8d3ea") : MUTED,
        }),
      );
      mids.forEach((line, i) => this.text(line, t.midX as number, base + i * TITLE_LINE, { font: this.f.regular, size: 7.875, color: INK }));
      this.right(row.amount, 548.25, base, {
        font: net || total || row.boldAmount ? this.f.bold : this.f.regular, size, color: row.negative ? RED : color,
      });
      this.y += h;
    }
  }

  /** Annexure A: who paid, how to reach them, the order, when it was paid, and how much. */
  payments(rows: PaymentRow[]) {
    const cols = { who: 63.75, contact: 214, order: 372, whoRight: 206, contactRight: 364, orderRight: 478 };
    const head: Style = { font: this.f.bold, size: 5.625, color: MUTED, spacing: 0.825 };
    const main: Style = { font: this.f.regular, size: 7.125, color: INK };
    const minor: Style = { font: this.f.regular, size: 6.375, color: MUTED };
    const drawHead = () => {
      this.c.rect(L, this.y, CW, 15, { fill: BAND });
      this.c.rect(L, this.y + 14.25, CW, 0.75, { fill: ROW_LINE });
      this.text("#", 47.25, this.y + 8.3, head);
      this.text("ATTENDEE & ORGANISATION", cols.who, this.y + 8.3, head);
      this.text("EMAIL & MOBILE", cols.contact, this.y + 8.3, head);
      this.text("ORDER ID & PAID ON", cols.order, this.y + 8.3, head);
      this.right("AMOUNT (INR)", 548.25, this.y + 8.3, head);
      this.y += 15;
    };
    const lines = (text: string, style: Style, width: number) => wrap(text, style.font, style.size, width).map((line) => ({ line, style }));
    drawHead();
    rows.forEach((p, i) => {
      const party = p.attendeeCount > 1
        ? `${plural(p.attendeeCount, "attendee")}${p.additionalAttendees ? `, including ${p.additionalAttendees}` : ""}`
        : "";
      const cells = [
        { x: cols.who, lines: [
          ...lines(p.name, { ...main, font: this.f.bold }, cols.whoRight - cols.who),
          ...lines(p.organization ?? "Organisation not given", minor, cols.whoRight - cols.who),
          ...(party ? lines(party, minor, cols.whoRight - cols.who) : []),
        ] },
        { x: cols.contact, lines: [
          ...lines(p.email || "Email not given", main, cols.contactRight - cols.contact),
          ...lines(p.phone ? readablePhone(p.phone) : "Mobile not given", minor, cols.contactRight - cols.contact),
        ] },
        { x: cols.order, lines: [
          ...lines(p.orderReference, main, cols.orderRight - cols.order),
          ...lines(p.paidAt ? dateAndTime(p.paidAt) : "Time not recorded", minor, cols.orderRight - cols.order),
        ] },
      ];
      const h = Math.max(...cells.map((c) => c.lines.length)) * 9.6 + 7.4;
      if (this.y + h > BOTTOM) {
        this.newPage();
        this.y += 8.5;
        drawHead();
      }
      const base = this.y + 10.4;
      this.text(String(i + 1), 47.25, base, { ...main, color: MUTED });
      for (const cell of cells) cell.lines.forEach(({ line, style }, n) => this.text(line, cell.x, base + n * 9.6, style));
      this.right(inr(p.amountPaise), 548.25, base, { ...main, font: this.f.bold });
      if (p.refundedPaise > 0) this.right(`Refunded ${inr(p.refundedPaise)}`, 548.25, base + 9.6, { ...minor, color: RED });
      this.y += h;
      this.c.rect(L, this.y - 0.75, CW, 0.75, { fill: ROW_LINE });
    });
    this.ensure(18);
    this.c.rect(L, this.y, CW, 18, { fill: BAND });
    const total: Style = { font: this.f.bold, size: 7.875, color: INK };
    this.text(`${plural(rows.length, "payment")} · ${plural(rows.reduce((sum, p) => sum + p.attendeeCount, 0), "attendee")}`, cols.who, this.y + 11.6, total);
    this.right(inr(rows.reduce((sum, p) => sum + p.amountPaise, 0)), 548.25, this.y + 11.6, total);
    this.y += 18;
  }

  /** Small grey line under a table. */
  smallPrint(str: string, slant = false) {
    const s: Style = { font: this.f.regular, size: slant ? 6.75 : 6.375, color: slant ? GREY : MUTED, slant };
    const lines = wrap(str, s.font, s.size, CW);
    this.ensure(lines.length * 9.8 + 3);
    lines.forEach((line, i) => this.text(line, L, this.y + (slant ? 10.4 : 9) + i * 9.3, s));
    this.y += (slant ? 3 : 1.7) + lines.length * 9.5;
  }

  /** Numbered notes. Each starts with a bold lead. */
  notes(items: Array<[lead: string, body: string]>) {
    const size = 7.125;
    items.forEach(([lead, body], i) => {
      const x = 53.8;
      const words = [...lead.split(" ").map((w) => ({ w, font: this.f.bold })), ...body.split(" ").map((w) => ({ w, font: this.f.regular }))];
      const lines: (typeof words)[] = [[]];
      let used = 0;
      const space = widthOf(" ", this.f.regular, size);
      for (const word of words) {
        const w = widthOf(word.w, word.font, size);
        if (used > 0 && used + space + w > R - x) {
          lines.push([]);
          used = 0;
        }
        lines[lines.length - 1].push(word);
        used += (used > 0 ? space : 0) + w;
      }
      const h = lines.length * 9.95 + 1.5;
      this.ensure(h);
      this.right(`${i + 1}.`, 51.2, this.y + 7.7, { font: this.f.regular, size, color: INK });
      lines.forEach((line, n) => {
        let cx = x;
        for (const { w, font } of line) {
          this.text(w, cx, this.y + 7.7 + n * 9.95, { font, size, color: INK });
          cx += widthOf(w, font, size) + space;
        }
      });
      this.y += h;
    });
  }

  signatures(names: string[]) {
    const w = 157.5;
    const h = 87.7;
    for (let start = 0; start < names.length; start += 3) {
      this.ensure(h);
      names.slice(start, start + 3).forEach((name, i) => {
        const x = 43.1 + i * 175.5;
        const mid = x + w / 2;
        this.box(x, this.y, w, h, { stroke: EDGE_STRONG });
        const lines = wrap(name, this.f.bold, 7.125, w - 14).slice(0, 2);
        lines.forEach((line, n) =>
          this.centred(line, mid, this.y + 17.6 - (lines.length - 1) * 4.45 + n * 8.9, { font: this.f.bold, size: 7.125, color: NAVY }),
        );
        ["AUTHORISED SIGNATORY NAME", "DESIGNATION", "SIGNATURE", "DATE"].forEach((label, n) => {
          this.centred(label, mid, this.y + 33.3 + n * 14.25, { font: this.f.regular, size: 5.25, color: MUTED, spacing: 0.75 });
          this.c.rect(x + 22.9, this.y + 38.6 + n * 14.25, w - 45.8, 0.75, { fill: INK });
        });
      });
      this.y += h + 8;
    }
  }

  footers() {
    this.pages.forEach((c, i) => {
      this.c = c;
      c.rect(L, 782.25, CW, 0.75, { fill: EDGE });
      this.logo(this.lit, 285.4, 787.1, 24.7);
      this.centred("Powered by Logic Intelligence Technologies", 297.6, 819, { font: this.f.brandSemi, size: 5.625, color: NAVY, spacing: 0.6 });
      this.right(`Page ${i + 1} of ${this.pages.length}`, R, 819, { font: this.f.regular, size: 6, color: MUTED });
    });
  }
}

// ---------------------------------------------------------------------------
// Logos
// ---------------------------------------------------------------------------

function initialsOf(name: string): string {
  return name.split(/\s+/).filter((w) => /^[a-z0-9]/i.test(w)).slice(0, 2).map((w) => w[0].toUpperCase()).join("") || "?";
}

async function loadLogo(doc: PDFDocument, name: string, logo: string | null): Promise<Logo> {
  const initials = initialsOf(name);
  if (!logo) return { image: null, initials };
  try {
    let bytes: Buffer;
    const builtin = /^builtin:([a-z0-9-]+)$/.exec(logo);
    if (builtin) {
      bytes = await readFile(path.join(process.cwd(), "public", "brand", "documents", `${builtin[1]}.png`));
    } else {
      let source: Buffer;
      if (/^\/brand\/[a-z0-9-]+\.png$/.test(logo)) {
        source = await readFile(path.join(process.cwd(), "public", "brand", path.basename(logo)));
      } else {
        const { data, error } = await createAdminClient().storage.from("member-portraits").download(logo);
        if (error || !data) throw new Error(error?.message ?? "empty download");
        source = Buffer.from(await data.arrayBuffer());
      }
      const size = 280;
      const circle = Buffer.from(`<svg width="${size}" height="${size}"><circle cx="${size / 2}" cy="${size / 2}" r="${size / 2}"/></svg>`);
      bytes = await sharp(source)
        .resize(size, size, { fit: "contain", background: "#ffffff" })
        .flatten({ background: "#ffffff" })
        .composite([{ input: circle, blend: "dest-in" }])
        .png()
        .toBuffer();
    }
    return { image: await doc.embedPng(new Uint8Array(bytes)), initials };
  } catch (err) {
    console.warn("[finance] logo unavailable:", logo, err instanceof Error ? err.message : err);
    return { image: null, initials };
  }
}

// ---------------------------------------------------------------------------
// The report
// ---------------------------------------------------------------------------

export type ReceiptSource = (expense: ExpenseRow) => Promise<{ bytes: Uint8Array; mime: string | null }>;

function categoryLabel(category: string): string {
  return (EXPENSE_CATEGORIES as Record<string, string>)[category] ?? category;
}

/** "She Builds Coimbatore team food adjustment" reads as "team food adjustment" under that partner's own heading. */
function withoutName(description: string, name: string): string {
  return description.toLowerCase().startsWith(`${name.toLowerCase()} `) ? description.slice(name.length + 1) : description;
}

export async function buildFinancialReportPdf(
  finance: EventFinance,
  opts: { includeReceipts: boolean; receiptSource?: ReceiptSource },
): Promise<Uint8Array> {
  const { event, summary: s } = finance;
  const expenses = finance.expenses.filter((e) => e.entryType !== "adjustment");
  const adjustments = finance.expenses.filter((e) => e.entryType === "adjustment");
  const partners = s.partners;
  const nameOf = new Map(partners.map((p) => [p.key, p.name]));
  const shareWords = SHARE_WORDS[partners.length];

  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  const [regular, semi, bold, title, brand, brandSemi] = await Promise.all(
    ["Inter-Regular.ttf", "Inter-SemiBold.ttf", "Inter-Bold.ttf", "Poppins-Bold.ttf", "Montserrat-Medium.ttf", "Montserrat-SemiBold.ttf"]
      .map((file) => embedDocFont(doc, file)),
  );
  const logos = await Promise.all(partners.map((p) => loadLogo(doc, p.name, p.logo)));
  const r = new Report(doc, { regular, semi, bold, title, brand, brandSemi }, logos, await loadLogo(doc, ISSUER.name, "builtin:lit"));
  const { f } = r;

  // Title -----------------------------------------------------------------------------------------------------------
  const reportDate = fullDate(finance.reportDate ? `${finance.reportDate}T12:00:00+05:30` : (finance.closedAt ?? new Date()));
  // The title sits level with the logos, as approved. With many partner logos it moves below them.
  const drop = partners.length > 3 ? 20 : 0;
  r.centred("FINANCIAL REPORT", 297.6, 104.2 + drop, { font: f.title, size: 19.5, color: NAVY, spacing: 2.25 });
  r.centred(
    [finance.sample ? "Sample document" : "", reportDate, opts.includeReceipts ? "With Receipts" : ""].filter(Boolean).join("  ·  "),
    297.6, 123 + drop, { font: f.brand, size: 7.875, color: GREY, spacing: 1.125 },
  );
  r.y = 138.4 + drop;

  // Parties ---------------------------------------------------------------------------------------------------------
  const label: Style = { font: f.semi, size: 5.625, color: MUTED, spacing: 0.975 };
  const strong: Style = { font: f.bold, size: 7.875, color: INK };
  const plain: Style = { font: f.regular, size: 7.875, color: INK };
  const party = partners.flatMap((p) => wrap(p.name, f.bold, 7.875, 227));
  const boxH = 24.2 + Math.max(party.length, 3) * TITLE_LINE;
  r.box(43.1, r.y, 246, boxH, { fill: BOX, stroke: EDGE });
  r.box(306.4, r.y, 246, boxH, { fill: BOX, stroke: EDGE });
  r.text("PREPARED FOR · EVENT PARTNERS", 52.3, r.y + 12.4, label);
  party.forEach((line, i) => r.text(line, 52.3, r.y + 25.8 + i * TITLE_LINE, strong));
  r.text("ISSUED BY", 315.9, r.y + 12.4, label);
  r.text("Coimbatore Startup Community", 315.9, r.y + 25.8, strong);
  r.text(`Platform: ${ISSUER.name}`, 315.9, r.y + 37.1, plain);
  r.text("Eachanari, Coimbatore, Tamil Nadu 641021, India", 315.9, r.y + 48.4, plain);
  r.y += boxH + 12;

  // Event -----------------------------------------------------------------------------------------------------------
  const eventTitle: Style = { font: f.title, size: 11.25, color: NAVY, spacing: 0.225 };
  const titleLines = wrap(event.title, f.title, 11.25, CW - 50);
  const venueLines = wrap(event.venue?.trim() || "To be confirmed", f.semi, 8.25, 235);
  const bandH = 41.6 + (titleLines.length - 1) * 15;
  const eventH = bandH + 36.4 + (venueLines.length - 1) * 11;
  r.box(43.1, r.y, 509.3, bandH, { fill: BAND, topOnly: true });
  r.box(43.1, r.y, 509.3, eventH, { stroke: EDGE_STRONG });
  r.c.rect(43.5, r.y + bandH, 508.5, 0.75, { fill: EDGE_STRONG });
  r.c.rect(297.8, r.y + bandH, 0.75, eventH - bandH, { fill: EDGE_STRONG });
  r.centred("EVENT", 297.6, r.y + 13.1, label);
  titleLines.forEach((line, i) => r.centred(line, 297.6, r.y + 30.3 + i * 15, eventTitle));
  const small: Style = { ...label, spacing: 1.05 };
  const value: Style = { font: f.semi, size: 8.25, color: INK };
  r.centred("DATE", 170.4, r.y + bandH + 12.7, small);
  r.centred(fullDate(event.startsAt), 170.4, r.y + bandH + 25.5, value);
  r.centred("VENUE", 425.2, r.y + bandH + 12.7, small);
  venueLines.forEach((line, i) => r.centred(line, 425.2, r.y + bandH + 25.5 + i * 11, value));
  r.y += eventH + 12;

  // Key figures -----------------------------------------------------------------------------------------------------
  const feesPaise = s.gatewayFeePaise + s.pgTaxPaise + s.packagePaise;
  const figures = [
    ["GROSS COLLECTION", inr(s.grossPaise)],
    ["FEES & CHARGES", inr(feesPaise)],
    ["NET EVENT EXPENSES", inr(s.netExpensesPaise)],
    [s.interimDeficit ? "NET DEFICIT" : "NET TO SHARE", inr(s.netPaise)],
  ];
  figures.forEach(([k, v], i) => {
    const x = 43.1 + i * 129;
    const last = i === figures.length - 1;
    r.box(x, r.y, 122.3, 37.5, { fill: last ? NAVY : undefined, stroke: EDGE });
    r.text(k, x + 7.7, r.y + 12.3, { font: f.regular, size: 5.625, color: last ? WHITE : MUTED, spacing: 0.825 });
    r.text(v, x + 7.7, r.y + 26.6, { font: f.title, size: 10.5, color: last ? WHITE : NAVY });
  });
  r.y += 37.9;

  // Income and expenditure ------------------------------------------------------------------------------------------
  const registrations = plural(finance.paymentCount, "confirmed registration");
  const attendees = plural(finance.attendeeCount, "attendee");
  const refundNote = !finance.feesComplete
    ? "Some refund records could not be read, so this figure may be incomplete"
    : s.refundedPaise > 0
      ? "Refunds completed through the payment gateway"
      : "No refunds issued";
  const expenseNote =
    adjustments.length === 0
      ? `${plural(expenses.length, "item")} · itemised overleaf`
      : `Total ${inr(s.expensesPaise)} less ${adjustments.length === 1 ? adjustments[0].description : "partner adjustments"} ${inr(s.adjustmentsPaise)} · itemised overleaf`;
  const lines: Row[] = [
    { no: "1", title: "Ticket receipts (gross)", sub: `${registrations} · ${attendees}`, amount: inr(s.grossPaise) },
    { no: "2", title: "Less: refunds", sub: refundNote, amount: minus(s.refundedPaise), negative: s.refundedPaise > 0 },
    { title: "Total collected (A)", amount: inr(s.collectedPaise), kind: "total" },
    { no: "3", title: "Less: platform & payment gateway fee", sub: "Registration and platform fee at 4% of gross collection", amount: minus(s.gatewayFeePaise), negative: s.gatewayFeePaise > 0 },
    { no: "4", title: "Less: PG taxes & charges", sub: s.pgTaxPaise > 0 ? "Taxes and charges levied by the payment gateway" : "None recorded", amount: minus(s.pgTaxPaise), negative: s.pgTaxPaise > 0 },
    ...(s.packagePaise > 0
      ? [{ no: "5", title: "Less: financial reporting package", sub: "Reporting, reconciliation and data handling", amount: minus(s.packagePaise), negative: true }]
      : []),
    { no: s.packagePaise > 0 ? "6" : "5", title: "Less: event expenses (net)", sub: expenses.length ? expenseNote : "No expenses recorded", amount: minus(s.netExpensesPaise), negative: s.netExpensesPaise > 0 },
    { title: "Total deductions", amount: inr(s.deductionsPaise), kind: "total" },
    { title: s.interimDeficit ? "NET DEFICIT (B)" : "NET TO SHARE (B)", sub: `${inr(s.collectedPaise)} − ${inr(s.deductionsPaise)}`, amount: inr(s.netPaise), kind: "net" },
  ];
  r.heading("Income & Expenditure Statement", 60);
  r.table({ titleX: 63.75, titleRight: 455, heads: { number: true, title: "Particulars", amount: "Amount (INR)" } }, lines);
  r.smallPrint(
    s.interimDeficit
      ? `Deficit in words: ${minorUnitsToIndianRupeesWords(-s.netPaise)}`
      : `Amount in words: ${minorUnitsToIndianRupeesWords(s.netPaise)}`,
    true,
  );

  // Settlement ------------------------------------------------------------------------------------------------------
  r.heading(shareWords ? `Equal ${shareWords.way}-Way Settlement (${shareWords.heading} Each)` : "Settlement", 100);
  r.table({ titleX: 103.75, titleRight: 430, heads: { title: "Organisation", amount: "Share (INR)" } }, [
    ...partners.map((p, i) => ({
      logo: logos[i],
      title: p.name,
      sub: s.interimDeficit ? "No surplus to share" : shareWords ? `Equal ${shareWords.fraction} share of net surplus` : "Full net surplus",
      amount: inr(p.sharePaise),
      boldAmount: true,
    })),
    { title: "Total distributed", amount: inr(s.surplusPaise), kind: "total" as const },
  ]);

  // Itemised expenses -----------------------------------------------------------------------------------------------
  r.newPage();
  r.heading("Itemised Event Expenses", 60);
  const paidFrom = (e: ExpenseRow) =>
    e.fundingSource === "event_collections" ? "Event collection" : `Advanced by ${nameOf.get(e.paidBy) ?? "another person"}`;
  const expenseRows: Row[] = expenses.map((e, i) => ({
    no: String(i + 1),
    title: e.description,
    sub: `${categoryLabel(e.category)} · ${shortDate(e.incurredOn)}`,
    mid: paidFrom(e),
    amount: inr(e.amountPaise),
  }));
  r.table(
    { titleX: 63.75, titleRight: 348, midX: 357, midRight: 474, heads: { number: true, title: "Description", mid: "Paid from", amount: "Amount (INR)" } },
    [
      ...(expenseRows.length ? expenseRows : [{ title: "No expenses recorded", amount: inr(0), boldTitle: false }]),
      { title: "Total event expenses", amount: inr(s.expensesPaise), kind: "total" },
      ...adjustments.map((a) => ({
        title: `Less: ${a.description}`,
        sub: a.notes || `Charged to ${nameOf.get(a.paidBy)}`,
        amount: minus(a.amountPaise),
        negative: true,
      })),
      ...(adjustments.length ? [{ title: "Net event expenses", amount: inr(s.netExpensesPaise), kind: "total" as const }] : []),
    ],
  );

  // Advance reconciliation, one per partner who advanced money or was charged an adjustment -------------------------
  const reconciled = partners.filter((p) => p.advancedPaise > 0 || p.adjustmentPaise > 0);
  for (const p of reconciled) reconciliation(r, p, expenses, adjustments);

  // Notes -----------------------------------------------------------------------------------------------------------
  r.heading("Notes & Basis of Preparation", 40);
  r.notes(reportNotes(finance, expenses, reconciled, opts.includeReceipts, shareWords?.count));

  // Sign-off --------------------------------------------------------------------------------------------------------
  r.heading("Review & Sign-off", 109);
  const consent = wrap(
    "By signing below, each organisation confirms that it has reviewed the figures in this report and agrees with the amounts shown for settlement.",
    f.regular, 7.125, CW,
  );
  consent.forEach((line, i) => r.text(line, L, r.y + 7.7 + i * 10.3, { font: f.regular, size: 7.125, color: INK }));
  r.y += consent.length * 10.3 + 11.3;
  r.signatures(partners.map((p) => p.name));

  if (opts.includeReceipts) {
    r.newPage();
    r.heading("Annexure A · Payment Details", 60);
    if (finance.payments.length) r.payments(finance.payments);
    else r.smallPrint("No confirmed payments were recorded for this event.");
    r.smallPrint("Personal data, for Coimbatore Startup Community's own records. Do not pass on email addresses or mobile numbers without the attendee's consent.");
    await appendReceipts(r, expenses, paidFrom, opts.receiptSource ?? storageReceiptSource);
  }

  r.footers();
  doc.setTitle(`${opts.includeReceipts ? "Financial Report with Receipts" : "Financial Report"}: ${event.title}`);
  doc.setAuthor("Coimbatore Startup Community");
  return doc.save();
}

function reconciliation(r: Report, p: PartnerSettlement, expenses: ExpenseRow[], adjustments: ExpenseRow[]) {
  const own = expenses.filter((e) => e.paidBy === p.key && e.fundingSource !== "event_collections");
  const charged = adjustments.filter((a) => a.paidBy === p.key);
  const owes = p.reimbursementPaise < 0;
  const result = p.reimbursementPaise === 0
    ? `Balance with ${p.name}`
    : p.reimbursed
      ? owes ? `Amount received from ${p.name}` : `Amount reimbursed to ${p.name}`
      : owes ? `Amount payable by ${p.name}` : `Amount payable to ${p.name}`;
  r.heading(`${p.name} · Advance Reconciliation`, 60);
  r.table({ titleX: 47.25, titleRight: 450, heads: { title: "Particulars", amount: "Amount (INR)" } }, [
    ...own.map((e) => ({ title: `${e.description}, advanced by ${p.name} (out of pocket)`, amount: inr(e.amountPaise), boldTitle: false })),
    ...charged.map((a) => ({ title: `Less: ${withoutName(a.description, p.name)}`, amount: minus(a.amountPaise), negative: true, boldTitle: false })),
    {
      title: result,
      amount: inr(Math.abs(p.reimbursementPaise)),
      kind: "total",
      pill: p.reimbursementPaise === 0 ? undefined : { text: p.reimbursed ? "PAID" : "DUE", good: p.reimbursed },
    },
  ]);
  const remarks = own.map((e) => e.notes?.trim()).filter(Boolean).join(" ");
  if (remarks) r.smallPrint(remarks);
}

function reportNotes(
  finance: EventFinance,
  expenses: ExpenseRow[],
  reconciled: PartnerSettlement[],
  withReceipts: boolean,
  partnerCount: string | undefined,
): Array<[string, string]> {
  const s = finance.summary;
  const expenseText: string[] = [];
  if (expenses.length === 0) expenseText.push("No expenses were recorded for this event.");
  if (s.directDisbursementPaise > 0) expenseText.push(`Expenses of ${inr(s.directDisbursementPaise)} were paid from the event collection.`);
  for (const p of reconciled) {
    const adjusted = p.adjustmentPaise > 0 ? " after adjusting the amounts charged to them" : "";
    if (p.advancedPaise > 0) {
      const state =
        p.reimbursementPaise <= 0
          ? "was set off against the amounts charged to them"
          : p.reimbursed
            ? `has been reimbursed${adjusted}`
            : `is to be reimbursed${adjusted}`;
      const own = expenses.filter((e) => e.paidBy === p.key && e.fundingSource !== "event_collections");
      const what = own.length === 1 ? `${own[0].description} of ${inr(p.advancedPaise)}` : inr(p.advancedPaise);
      expenseText.push(`${what} was advanced by ${p.name} and ${state}, as set out in the reconciliation above.`);
    } else {
      expenseText.push(`${inr(p.adjustmentPaise)} was charged to ${p.name}, as set out in the reconciliation above.`);
    }
  }
  if (s.expensesPaidByOtherPaise > 0) expenseText.push(`${inr(s.expensesPaidByOtherPaise)} was paid by someone outside the partner organisations and is to be reimbursed to them.`);

  const refunds = !finance.feesComplete
    ? "Some refund records could not be read when this report was prepared, so the refund total may be incomplete."
    : s.refundedPaise > 0
      ? `Refunds of ${inr(s.refundedPaise)} were issued.`
      : "No refunds were issued.";
  return [
    ["Currency.", "All amounts are stated in Indian Rupees (INR)."],
    ["Ticket receipts.", `Ticket receipts represent the confirmed online payments for ${plural(finance.paymentCount, "registration")} (${plural(finance.attendeeCount, "attendee")}). ${refunds}`],
    ["Fees and charges.", `The platform and registration fee is charged at 4% of gross collection. Payment gateway taxes and charges are shown as a separate line.${s.packagePaise > 0 ? " The financial reporting package was requested for this event." : ""}`],
    ["Event expenses.", expenseText.join(" ")],
    ["Settlement.", `${
      s.interimDeficit
        ? "Costs exceed the amount collected, so there is no surplus to share."
        : partnerCount
          ? `The net surplus is shared equally among the ${partnerCount} organisations.`
          : `The net surplus belongs to ${s.partners[0].name}.`
    } Payouts are settled manually; this report records the amounts due and does not move money.`],
    ["Supporting documents.", `${withReceipts ? "Every confirmed payment is listed in Annexure A. " : ""}${
      withReceipts && expenses.some((e) => e.receiptPath)
        ? "Expense receipts are attached in Annexure B; any others are held by Coimbatore Startup Community and are available on request."
        : "Receipts for the expenses above are held by Coimbatore Startup Community and are available on request."
    }`],
    ["Issuance.", "At the request of the event partners for a financial report of this event, the report has been prepared and issued by Logic Intelligence Technologies, Technology Partner of Coimbatore Startup Community."],
    ...(finance.sample ? [["Sample.", "Every figure and receipt in this document is made up for preview. Nothing here is real."] as [string, string]] : []),
  ];
}

// ---------------------------------------------------------------------------
// Annexure B: expense receipts
// ---------------------------------------------------------------------------

type ReceiptItem = { expense: ExpenseRow; number: number } & (
  | { kind: "missing" }
  | { kind: "image"; image: PDFImage }
  | { kind: "pdf"; pages: PDFEmbeddedPage[] }
);

const storageReceiptSource: ReceiptSource = async (expense) => {
  const admin = createAdminClient();
  const { data, error } = await admin.storage.from("event-receipts").download(expense.receiptPath as string);
  if (error || !data) throw new Error(error?.message ?? "empty download");
  return { bytes: new Uint8Array(await data.arrayBuffer()), mime: expense.receiptMime };
};

async function loadReceipt(r: Report, expense: ExpenseRow, number: number, source: ReceiptSource): Promise<ReceiptItem> {
  try {
    const { bytes, mime } = await source(expense);
    if (mime === "application/pdf") {
      const src = await PDFDocument.load(bytes, { ignoreEncryption: true });
      // A completely blank page has nothing to copy, and copying it would stop the whole report.
      const filled = src.getPageIndices().filter((i) => src.getPage(i).node.Contents());
      if (filled.length === 0) throw new Error("the receipt PDF is blank");
      return { kind: "pdf", expense, number, pages: await r.doc.embedPdf(src, filled) };
    }
    // Phone photos carry their rotation as a tag that PDF viewers ignore, and are far larger than a page needs.
    const upright = await sharp(Buffer.from(bytes)).rotate().resize(1600, 2200, { fit: "inside", withoutEnlargement: true })
      .flatten({ background: "#ffffff" }).jpeg({ quality: 85 }).toBuffer();
    return { kind: "image", expense, number, image: await r.doc.embedJpg(new Uint8Array(upright)) };
  } catch (err) {
    console.warn("[finance] receipt attach failed:", expense.id, err instanceof Error ? err.message : err);
    return { kind: "missing", expense, number };
  }
}

/** Adds the receipts on file. Receipts are optional, so expenses without one are simply left out. */
async function appendReceipts(r: Report, expenses: ExpenseRow[], paidFrom: (e: ExpenseRow) => string, source: ReceiptSource) {
  const withReceipt = expenses.filter((e) => e.receiptPath);
  const items: ReceiptItem[] = [];
  for (let i = 0; i < withReceipt.length; i++) items.push(await loadReceipt(r, withReceipt[i], i + 1, source));

  for (const it of items) {
    if (it.kind === "missing") {
      receiptPage(r, it, "", items.length, paidFrom);
      r.box(43.1, r.y + 8, 509.3, 48, { fill: BOX, stroke: EDGE });
      r.text("This receipt could not be attached automatically.", 55, r.y + 29, { font: r.f.bold, size: 7.875, color: INK });
      r.text("Please request it from Coimbatore Startup Community before sharing this report.", 55, r.y + 42, { font: r.f.regular, size: 7.125, color: MUTED });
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
      receiptPage(r, it, sources.length > 1 ? ` (Page ${idx + 1} of ${sources.length})` : "", items.length, paidFrom);
      const top = r.y + 8;
      const scale = Math.min((CW - 16) / src.width, (BOTTOM - top - 16) / src.height, 1);
      const w = src.width * scale;
      const h = src.height * scale;
      r.box(43.1, top, 509.3, h + 16, { fill: WHITE, stroke: EDGE_STRONG });
      src.draw(L + (CW - w) / 2, top + 8, w, h);
    });
  }
}

/** Starts a receipt page: a heading, then one row naming the expense, ready for the receipt below it. */
function receiptPage(r: Report, it: ReceiptItem, suffix: string, total: number, paidFrom: (e: ExpenseRow) => string) {
  r.newPage();
  r.heading(`Annexure B · Expense Receipt ${it.number} of ${total}${suffix}`, 60);
  r.table({ titleX: 47.25, titleRight: 450, heads: { title: "Expense", amount: "Amount (INR)" } }, [
    {
      title: it.expense.description,
      sub: `${categoryLabel(it.expense.category)} · ${shortDate(it.expense.incurredOn)} · ${paidFrom(it.expense)}`,
      amount: inr(it.expense.amountPaise),
      boldAmount: true,
    },
  ]);
}
