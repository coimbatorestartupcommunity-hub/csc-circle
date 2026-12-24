import "server-only";
import fontkit from "@pdf-lib/fontkit";
import sharp from "sharp";
import { PDFDocument, type PDFEmbeddedPage, type PDFImage } from "pdf-lib";
import { createAdminClient } from "@/lib/supabase/admin";
import { EXPENSE_CATEGORIES, type PartnerSettlement } from "@/lib/finance/event-finance";
import { ISSUER } from "@/lib/finance/issuer";
import { minorUnitsToIndianRupeesWords } from "@/lib/finance/money-words";
import { ticketAmounts } from "@/lib/finance/attendees";
import { displayPhone } from "@/lib/phone/key";
import { fullDate, hex, inr, shortDate, widthOf, wrap } from "@/lib/finance/pdf-kit";
import {
  BAND, BOTTOM, BOX, BrandedDocument, CW, EDGE, EDGE_STRONG, GREY, H, INK, L, loadDocumentFonts, loadLogo, MUTED, NAVY, R, RED, ROW_LINE, TOP, WHITE,
  type Logo, type Style,
} from "@/lib/pdf/branded-document";
import type { EventFinance, ExpenseRow, PaymentRow } from "@/lib/finance/event-report";

/**
 * Final financial report PDF. The version with receipts adds Annexure A, every attendee with their payment, and
 * Annexure B, the expense receipts on file.
 *
 * Both versions use the approved report design: A4, partner logos at the top left, the Technology Partner logo at the
 * top right, a centred title, two party boxes, the event band, four key figures, the income and expenditure
 * statement, the equal settlement, the itemised expenses, the advance reconciliation, notes, and the sign-off boxes.
 * Every distance below was measured from the approved PDF, in points from the top left of the page.
 */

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

function dateAndTime(iso: string): string {
  const time = new Date(iso).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", hour12: true, timeZone: "Asia/Kolkata" });
  return `${shortDate(iso)}, ${time.toUpperCase()}`;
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

/** Distances in the notes and the sign-off: as approved, and the smallest that still read well. */
const GAPS = { heading: [14.3, 9.3], noteLine: [9.95, 9.3], note: [1.5, 0.7], signatures: [11.3, 7] } as const;
const SIGNATURE_BOX = 87.7;
/** Three signature boxes in a row as approved; two and four organisations get two wider ones, so every row is full. */
const signaturesPerRow = (organisations: number) => (organisations === 2 || organisations === 4 ? 2 : 3);

class Report extends BrandedDocument {
  /** 0 = the approved distances, 1 = the smallest ones. */
  tight = 0;

  protected override headingGap(): number {
    return this.gap("heading");
  }

  gap(name: keyof typeof GAPS): number {
    const [normal, smallest] = GAPS[name];
    return normal - (normal - smallest) * this.tight;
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
    const measured = rows.map((row) => {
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
      return { row, net, total, titleFont, size, lineH, titles, subs, mids, h: text + (total ? 6.6 : net ? 6 : 6.7) };
    });
    // The last item stays on the same page as the totals below it.
    const last = rows.findLastIndex((row) => !row.kind);
    measured.forEach(({ row, net, total, titleFont, size, lineH, titles, subs, mids, h }, index) => {
      const needed = index === last ? measured.slice(index).reduce((sum, m) => sum + m.h, 0) : h;
      if (this.y + needed > BOTTOM) {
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
    });
  }

  /**
   * Annexure A: every ticket on its own line, all lines equally high. Tickets bought in one payment stay together and are
   * marked as a group.
   */
  attendees(payments: PaymentRow[], tail: number) {
    const cols = { who: [63.75, 196], contact: [204, 346], order: [354, 449], ticket: [458, 492] } as const;
    const head: Style = { font: this.f.bold, size: 5.625, color: MUTED, spacing: 0.825 };
    const main: Style = { font: this.f.regular, size: 7.125, color: INK };
    const minor: Style = { font: this.f.regular, size: 6.375, color: MUTED };
    const strong: Style = { ...main, font: this.f.bold };
    const LINE = 9.6;
    const drawHead = () => {
      this.c.rect(L, this.y, CW, 15, { fill: BAND });
      this.c.rect(L, this.y + 14.25, CW, 0.75, { fill: ROW_LINE });
      this.text("#", 47.25, this.y + 8.3, head);
      this.text("ATTENDEE & ORGANISATION", cols.who[0], this.y + 8.3, head);
      this.text("EMAIL & MOBILE", cols.contact[0], this.y + 8.3, head);
      this.text("ORDER ID & PAID ON", cols.order[0], this.y + 8.3, head);
      this.text("TICKET", cols.ticket[0], this.y + 8.3, head);
      this.right("AMOUNT (INR)", 548.25, this.y + 8.3, head);
      this.y += 15;
    };
    // One line where possible, a little smaller when that is enough. Only longer text wraps; nothing is cut off.
    const lines = (text: string, style: Style, [left, right]: readonly [number, number]) => {
      let size = style.size;
      while (size > style.size - 1.2 && widthOf(text, style.font, size) > right - left) size -= 0.1;
      if (widthOf(text, style.font, size) <= right - left) return [{ line: text, style: { ...style, size } }];
      return wrap(text, style.font, style.size, right - left).map((line) => ({ line, style }));
    };

    let number = 0;
    const groups = payments.map((p) => {
      const amounts = ticketAmounts(p.amountPaise, p.attendees.length);
      const people = p.attendees.map((a, i) => {
        const cells = [
          { x: cols.who[0], lines: [...lines(a.name, strong, cols.who), ...lines(a.organization ?? "Organisation not given", minor, cols.who)] },
          { x: cols.contact[0], lines: [...lines(a.email ?? "Email not given", main, cols.contact), ...lines(a.phone ? displayPhone(a.phone) : "Mobile not given", minor, cols.contact)] },
          { x: cols.order[0], lines: [...lines(p.orderReference, { ...main, font: this.f.semi }, cols.order), ...lines(p.paidAt ? dateAndTime(p.paidAt) : "Time not recorded", minor, cols.order)] },
          { x: cols.ticket[0], lines: lines(`${i + 1} of ${p.attendees.length}`, main, cols.ticket) },
        ];
        const below = i === 0 && p.refundedPaise > 0
          ? { text: `Refunded ${inr(p.refundedPaise)}`, color: RED }
          : p.attendees.length > 1 ? { text: `of ${inr(p.amountPaise)}`, color: MUTED } : null;
        number += 1;
        return { number, cells, amount: inr(amounts[i]), below, lineCount: Math.max(2, ...cells.map((c) => c.lines.length)) };
      });
      return { people, lineCount: people.reduce((sum, person) => sum + person.lineCount, 0) };
    });

    // Slightly closer lines when that keeps the whole list on one page.
    const count = number;
    const room = BOTTOM - this.y - 15 - tail;
    const fitting = (room - groups.reduce((sum, g) => sum + g.lineCount, 0) * LINE) / count;
    const pad = fitting >= 5 ? Math.min(7.4, fitting - 0.01) : 7.4;
    const heightOf = (g: (typeof groups)[number]) => g.lineCount * LINE + g.people.length * pad;

    // The list is split between payments, and the last page never holds only a line or two.
    const pages: (typeof groups)[] = [[]];
    let left = room + tail;
    for (const group of groups) {
      if (heightOf(group) > left && pages[pages.length - 1].length) {
        pages.push([]);
        left = BOTTOM - TOP - 8.5 - 15;
      }
      pages[pages.length - 1].push(group);
      left -= heightOf(group);
    }
    if (left < tail) pages.push([]);
    const last = pages[pages.length - 1];
    const before = pages[pages.length - 2];
    while (before && before.length > 1 && last.reduce((sum, g) => sum + g.people.length, 0) < 5) last.unshift(before.pop() as (typeof groups)[number]);

    pages.forEach((page, index) => {
      if (index > 0) {
        this.newPage();
        this.y += 8.5;
      }
      drawHead();
      for (const group of page) {
        const together = group.people.length > 1;
        if (together) this.c.rect(L, this.y, CW, heightOf(group), { fill: BOX });
        const start = this.y;
        for (const person of group.people) {
          const base = this.y + pad / 2 + 6.7;
          this.text(String(person.number), 47.25, base, { ...main, color: MUTED });
          for (const cell of person.cells) cell.lines.forEach(({ line, style }, n) => this.text(line, cell.x, base + n * LINE, style));
          this.right(person.amount, 548.25, base, strong);
          if (person.below) this.right(person.below.text, 548.25, base + LINE, { ...minor, color: person.below.color });
          this.y += person.lineCount * LINE + pad;
          this.c.rect(L, this.y - 0.75, CW, 0.75, { fill: ROW_LINE });
        }
        if (together) this.c.rect(L, start, 1.5, this.y - start - 0.75, { fill: NAVY });
      }
    });
    this.c.rect(L, this.y, CW, 18, { fill: BAND });
    const total: Style = { font: this.f.bold, size: 7.875, color: INK };
    this.text(`Total: ${plural(count, "attendee")} · ${plural(payments.length, "payment")}`, cols.who[0], this.y + 11.6, total);
    this.right(inr(payments.reduce((sum, p) => sum + p.amountPaise, 0)), 548.25, this.y + 11.6, total);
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

  /** Breaks the numbered notes into lines. Each note starts with a bold lead. */
  noteLines(items: Array<[lead: string, body: string]>) {
    const size = 7.125;
    const space = widthOf(" ", this.f.regular, size);
    return items.map(([lead, body]) => {
      const words = [...lead.split(" ").map((w) => ({ w, font: this.f.bold })), ...body.split(" ").map((w) => ({ w, font: this.f.regular }))];
      const lines: (typeof words)[] = [[]];
      let used = 0;
      for (const word of words) {
        const w = widthOf(word.w, word.font, size);
        if (used > 0 && used + space + w > R - 53.8) {
          lines.push([]);
          used = 0;
        }
        lines[lines.length - 1].push(word);
        used += (used > 0 ? space : 0) + w;
      }
      return lines;
    });
  }

  notes(notes: ReturnType<Report["noteLines"]>) {
    const size = 7.125;
    const space = widthOf(" ", this.f.regular, size);
    notes.forEach((lines, i) => {
      const h = lines.length * this.gap("noteLine") + this.gap("note");
      this.ensure(h);
      this.right(`${i + 1}.`, 51.2, this.y + 7.7, { font: this.f.regular, size, color: INK });
      lines.forEach((line, n) => {
        let cx = 53.8;
        for (const { w, font } of line) {
          this.text(w, cx, this.y + 7.7 + n * this.gap("noteLine"), { font, size, color: INK });
          cx += widthOf(w, font, size) + space;
        }
      });
      this.y += h;
    });
  }

  /**
   * Makes room for the notes and the sign-off together, so the signatures never stand alone on a page: with slightly
   * smaller distances when that is enough, otherwise both move to the next page.
   */
  makeRoomForSignOff(notes: ReturnType<Report["noteLines"]>, consentLines: number, organisations: number) {
    const height = (tight: number) => {
      this.tight = tight;
      const rows = Math.ceil(organisations / signaturesPerRow(organisations));
      return 2 * (this.gap("heading") + 20.3) + notes.reduce((sum, lines) => sum + lines.length * this.gap("noteLine") + this.gap("note"), 0)
        + consentLines * 10.3 + this.gap("signatures") + rows * SIGNATURE_BOX + (rows - 1) * 8;
    };
    const room = BOTTOM - this.y;
    const [normal, smallest] = [height(0), height(1)];
    this.tight = 0;
    if (smallest > room) this.newPage();
    // Four points more than needed, so the signatures do not touch the footer.
    else if (normal > room) this.tight = Math.min(1, (normal - room + 4) / (normal - smallest));
  }

  signatures(names: string[]) {
    const perRow = signaturesPerRow(names.length);
    const [w, step] = perRow === 2 ? [245.3, 263.3] : [157.5, 175.5];
    const h = SIGNATURE_BOX;
    for (let start = 0; start < names.length; start += perRow) {
      this.ensure(h);
      names.slice(start, start + perRow).forEach((name, i) => {
        const x = 43.1 + i * step;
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
  const logos = await Promise.all(partners.map((p) => loadLogo(doc, p.name, p.logo)));
  const r = new Report(doc, await loadDocumentFonts(doc, finance), logos, await loadLogo(doc, ISSUER.name, "builtin:lit"));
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
  r.heading(shareWords ? `Equal ${shareWords.way}-Way Settlement (${shareWords.heading} Each)` : "Settlement", 33 + partners.length * 32.2);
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

  // Itemised expenses, on the second page as approved. Settlements of many partners start there, and these follow them. -
  if (r.pages.length === 1) r.newPage();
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

  // Notes and sign-off, always on the same page ---------------------------------------------------------------------
  const notes = r.noteLines(reportNotes(finance, expenses, reconciled, opts.includeReceipts, shareWords?.count));
  const consent = wrap(
    "By signing below, each organisation confirms that it has reviewed the figures in this report and agrees with the amounts shown for settlement.",
    f.regular, 7.125, CW,
  );
  r.makeRoomForSignOff(notes, consent.length, partners.length);
  r.heading("Notes & Basis of Preparation", 40);
  r.notes(notes);
  r.heading("Review & Sign-off", consent.length * 10.3 + r.gap("signatures") + SIGNATURE_BOX);
  consent.forEach((line, i) => r.text(line, L, r.y + 7.7 + i * 10.3, { font: f.regular, size: 7.125, color: INK }));
  r.y += consent.length * 10.3 + r.gap("signatures");
  r.signatures(partners.map((p) => p.name));
  r.tight = 0;

  if (opts.includeReceipts) {
    r.newPage();
    r.heading("Annexure A · Attendee & Payment Details", 60);
    if (finance.payments.length) {
      const groups = finance.payments.some((p) => p.attendees.length > 1);
      const intro = groups
        ? "Every ticket is listed on its own line. Tickets bought in one payment share an order ID and are marked with a blue bar."
        : "Every ticket is listed on its own line, with the payment it belongs to.";
      r.text(intro, L, r.y + 7.7, { font: f.regular, size: 7.125, color: INK });
      r.y += 15;
      r.attendees(finance.payments, 31);
    } else r.smallPrint("No confirmed payments were recorded for this event.");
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
    ["Supporting documents.", `${withReceipts ? "Every attendee and confirmed payment is listed in Annexure A. " : ""}${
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
