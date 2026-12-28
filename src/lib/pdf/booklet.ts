import "server-only";

import fontkit from "@pdf-lib/fontkit";
import { PDFDocument, PDFString, type Color, type PDFFont } from "pdf-lib";
import { clean, hex, widthOf } from "@/lib/finance/pdf-kit";
import { BAND, BOTTOM, BrandedDocument, CW, EDGE, EDGE_STRONG, H, INK, L, loadDocumentFonts, loadLogo, MUTED, NAVY, R, ROW_LINE, WHITE, type DocumentFonts, type Logo, type Style } from "@/lib/pdf/branded-document";

/**
 * Documents that people read and write on, such as the event calendar or the call list: the approved CSC layout with
 * larger text, lists, tables and boxes to tick. Text may contain **bold** parts. Nothing is cut off: a table row that
 * does not fit any more starts on the next page, together with the table's heading.
 */
const TINT = hex("#eef3fb");
const LINK = hex("#1d4ed8");
const PAGE_TOP = 78;
const BODY = 9.4;
const LEADING = 14;

interface Run { text: string; font: PDFFont; width: number }

export type Cell = string | { text: string; bold?: boolean; muted?: boolean; url?: string } | { boxes: { label: string; done?: boolean }[] } | { lines: number };
export interface Column { title: string; width: number }

export class Booklet extends BrandedDocument {
  constructor(doc: PDFDocument, f: DocumentFonts, private readonly csc: Logo, lit: Logo, private readonly title: string, private readonly subtitle: string, private readonly meta: string) {
    super(doc, f, [csc], lit);
  }

  static async create(o: { title: string; subtitle: string; meta: string; content: unknown }): Promise<Booklet> {
    const doc = await PDFDocument.create();
    doc.registerFontkit(fontkit);
    doc.setTitle(o.title);
    doc.setAuthor("Coimbatore Startup Community");
    doc.setCreator("CSC Circle");
    const fonts = await loadDocumentFonts(doc, [o, "₹"], true);
    const [csc, lit] = await Promise.all([loadLogo(doc, "Coimbatore Startup Community", "/brand/csc-logo.png"), loadLogo(doc, "Logic Intelligence Technologies", "builtin:lit")]);
    const book = new Booklet(doc, fonts, csc, lit, o.title, o.subtitle, o.meta);
    book.cover();
    return book;
  }

  /** The first page shows both logos and the title. The others have a slim line with the title. */
  override newPage() {
    if (this.pages.length === 0) return super.newPage();
    this.startPage();
    this.logo(this.csc, L, 33, 26);
    this.text(this.title, L + 35, 50, { font: this.f.title, size: 9, color: NAVY });
    this.right("Coimbatore Startup Community", R, 50, { font: this.f.regular, size: 7.5, color: MUTED });
    this.c.rect(L, 66, CW, 0.75, { fill: EDGE });
    this.y = PAGE_TOP;
  }

  private cover() {
    const style: Style = { font: this.f.title, size: 21, color: NAVY };
    const lines = this.fold(this.title, style.font, style.size, CW - 20);
    let y = 142;
    for (const line of lines) {
      this.centred(line, L + CW / 2, y, style);
      y += 26;
    }
    for (const line of this.fold(this.subtitle, this.f.regular, 10.5, CW - 60)) {
      this.centred(line, L + CW / 2, y - 4, { font: this.f.regular, size: 10.5, color: INK });
      y += 15;
    }
    this.centred(this.meta, L + CW / 2, y + 3, { font: this.f.semi, size: 8.25, color: MUTED });
    this.y = y + 14;
  }

  private fold(text: string, font: PDFFont, size: number, max: number): string[] {
    return this.layout(text, font, font, size, max).map((line) => line.map((run) => run.text).join(""));
  }

  /** Breaks a text with **bold** parts into lines. A word that is wider than the column is divided. */
  private layout(text: string, regular: PDFFont, bold: PDFFont, size: number, max: number): Run[][] {
    const lines: Run[][] = [];
    for (const paragraph of text.split("\n")) {
      let line: Run[] = [];
      let width = 0;
      const push = () => { lines.push(line); line = []; width = 0; };
      const words = paragraph.split("**").flatMap((part, i) => (part.match(/\s+|[^\s]+/g) ?? []).map((word) => ({ word: /^\s+$/.test(word) ? " " : word, font: i % 2 ? bold : regular })));
      words.forEach(({ word, font }, index) => {
        if (word === " ") {
          if (line.length) { const w = widthOf(" ", font, size); line.push({ text: " ", font, width: w }); width += w; }
          return;
        }
        // Parts that touch, such as a bold word and its comma, stay together.
        let ahead = widthOf(word, font, size);
        for (let i = index + 1; i < words.length && words[i].word !== " "; i++) ahead += widthOf(words[i].word, words[i].font, size);
        if (width && width + Math.min(ahead, max) > max && line.at(-1)?.text === " ") push();
        for (let rest = word; rest;) {
          let piece = rest;
          while (piece.length > 1 && width + widthOf(piece, font, size) > max) piece = piece.slice(0, -1);
          const w = widthOf(piece, font, size);
          line.push({ text: piece, font, width: w });
          width += w;
          rest = rest.slice(piece.length);
          if (rest) push();
        }
      });
      push();
    }
    return lines;
  }

  private drawLine(line: Run[], x: number, y: number, size: number, color: Color) {
    let cx = x;
    for (const run of line) {
      if (run.text !== " ") this.text(clean(run.text, run.font), cx, y, { font: run.font, size, color });
      cx += run.width;
    }
  }

  /** Text over the full width, or from `indent`. Continues on the next page when it is long. */
  para(text: string, o: { size?: number; leading?: number; indent?: number; color?: Color; after?: number; /** Not divided between two pages. */ whole?: boolean } = {}) {
    const { size = BODY, leading = LEADING, indent = 0, color = INK, after = 5 } = o;
    const lines = this.layout(text, this.f.regular, this.f.semi, size, CW - indent);
    if (o.whole) this.ensure(lines.length * leading);
    for (const line of lines) {
      this.ensure(leading);
      this.drawLine(line, L + indent, this.y + size, size, color);
      this.y += leading;
    }
    this.y += after;
  }

  sub(title: string, keep = 40) {
    this.ensure(22 + keep);
    this.y += 6;
    for (const line of this.fold(title, this.f.title, 10.5, CW)) {
      this.text(line, L, this.y + 10, { font: this.f.title, size: 10.5, color: NAVY });
      this.y += 15;
    }
    this.y += 2;
  }

  list(items: string[], o: { numbered?: boolean; boxes?: boolean; size?: number } = {}) {
    const size = o.size ?? BODY;
    const indent = o.boxes ? 19 : o.numbered ? 17 : 12;
    items.forEach((item, index) => {
      const lines = this.layout(item, this.f.regular, this.f.semi, size, CW - indent);
      this.ensure(Math.min(lines.length, 3) * LEADING);
      if (o.boxes) this.tick(L, this.y + 1);
      else if (o.numbered) this.text(`${index + 1}.`, L, this.y + size, { font: this.f.semi, size, color: NAVY });
      else this.c.page.drawCircle({ x: L + 3, y: H - this.y - size + 3, size: 1.6, color: NAVY });
      for (const line of lines) {
        this.ensure(LEADING);
        this.drawLine(line, L + indent, this.y + size, size, INK);
        this.y += LEADING;
      }
      this.y += 2.5;
    });
    this.y += 4;
  }

  /** An empty box to tick with a pen. */
  tick(x: number, y: number, size = 10.5, done = false) {
    this.box(x, y, size, size, { fill: done ? NAVY : WHITE, stroke: NAVY, radius: 2 });
    if (done) this.c.page.drawSvgPath(`M ${size * 0.24} ${size * 0.52} L ${size * 0.44} ${size * 0.72} L ${size * 0.77} ${size * 0.3}`, { x, y: H - y, borderColor: WHITE, borderWidth: 1.3 });
  }

  /** Something that is read out or must not be missed: on a light ground with a line at the left. */
  quote(label: string, text: string) {
    const size = 9.8;
    const leading = 15;
    // A little space after each paragraph.
    let rest = text.split("\n").flatMap((part) => this.layout(part, this.f.regular, this.f.semi, size, CW - 30).map((line, i, all) => ({ line, gap: i === all.length - 1 ? 6 : 0 })));
    let first = true;
    while (rest.length) {
      const head = first && label ? 16 : 4;
      if (this.y + head + Math.min(rest.length, 3) * leading + 12 > BOTTOM) this.newPage();
      let fits = 0;
      let used = 0;
      while (fits < rest.length && (fits === 0 || this.y + head + used + leading + 12 <= BOTTOM)) used += leading + rest[fits++].gap;
      const part = rest.slice(0, fits);
      const height = head + used + 5;
      this.c.rect(L, this.y, CW, height, { fill: TINT });
      this.c.rect(L, this.y, 3, height, { fill: NAVY });
      if (first && label) this.text(label.toUpperCase(), L + 15, this.y + 13, { font: this.f.semi, size: 6.4, color: MUTED, spacing: 0.8 });
      let top = this.y + head + 11;
      for (const { line, gap } of part) {
        this.drawLine(line, L + 15, top, size, INK);
        top += leading + gap;
      }
      this.y += height;
      rest = rest.slice(fits);
      first = false;
      if (rest.length) this.newPage();
    }
    this.y += 8;
  }

  /** Lines to write on. */
  blank(lines = 1) {
    this.ensure(lines * 20 + 4);
    for (let i = 0; i < lines; i++) this.c.rect(L, this.y + 15 + i * 20, CW, 0.7, { fill: EDGE_STRONG });
    this.y += lines * 20 + 4;
  }

  private measure(columns: Column[], rows: Cell[][], size: number) {
    const leading = size * 1.42;
    const pad = 5;
    const total = columns.reduce((sum, column) => sum + column.width, 0);
    const widths = columns.map((column) => (column.width / total) * CW);
    const measured = rows.map((row) => {
      const cells = row.map((cell, i) => {
        const max = widths[i] - pad * 2;
        if (typeof cell === "object" && "boxes" in cell) return { cell, lines: [] as Run[][], height: cell.boxes.length * 13.5 };
        if (typeof cell === "object" && "lines" in cell) return { cell, lines: [] as Run[][], height: cell.lines * 15 };
        const bold = typeof cell === "object" && cell.bold;
        const lines = this.layout(typeof cell === "string" ? cell : cell.text, bold ? this.f.semi : this.f.regular, this.f.semi, size, max);
        return { cell, lines, height: lines.length * leading };
      });
      return { cells, height: Math.max(...cells.map((cell) => cell.height)) + pad * 2 };
    });
    return { measured, widths, leading, pad };
  }

  /** How high a table is, to keep it together with its heading. */
  tableHeight(columns: Column[], rows: Cell[][], size = 8.2): number {
    return 19 + this.measure(columns, rows, size).measured.reduce((sum, row) => sum + row.height, 0);
  }

  /** A table. Column widths are shares of the page width. */
  table(columns: Column[], rows: Cell[][], size = 8.2) {
    const { measured, widths, leading, pad } = this.measure(columns, rows, size);
    const lefts = widths.map((_, i) => L + widths.slice(0, i).reduce((sum, width) => sum + width, 0));
    const header = () => {
      this.box(L, this.y, CW, 19, { fill: NAVY, radius: 4, topOnly: true });
      columns.forEach((column, i) => this.text(column.title, lefts[i] + pad, this.y + 12.4, { font: this.f.semi, size: 7.3, color: WHITE }));
      this.y += 19;
    };
    if (this.y + 19 + (measured[0]?.height ?? 0) > BOTTOM) this.newPage();
    header();
    measured.forEach(({ cells, height }, index) => {
      if (this.y + height > BOTTOM) { this.newPage(); header(); }
      if (index % 2) this.c.rect(L, this.y, CW, height, { fill: BAND });
      cells.forEach(({ cell, lines }, i) => {
        const x = lefts[i] + pad;
        if (typeof cell === "object" && "boxes" in cell) {
          cell.boxes.forEach(({ label, done }, k) => {
            this.tick(x, this.y + pad + k * 13.5, 9, done);
            this.text(label, x + 13, this.y + pad + 7.4 + k * 13.5, { font: this.f.regular, size: 7.2, color: INK });
          });
          return;
        }
        if (typeof cell === "object" && "lines" in cell) {
          for (let k = 1; k <= cell.lines; k++) this.c.rect(x, this.y + pad + k * 15 - 3, widths[i] - pad * 2, 0.6, { fill: EDGE_STRONG });
          return;
        }
        const url = typeof cell === "object" ? cell.url : undefined;
        const color = url ? LINK : typeof cell === "object" && cell.muted ? MUTED : INK;
        lines.forEach((line, k) => this.drawLine(line, x, this.y + pad + size * 0.92 + k * leading, size, color));
        if (url) this.link(x, this.y + pad, widths[i] - pad * 2, lines.length * leading, url);
      });
      this.y += height;
      this.c.rect(L, this.y - 0.6, CW, 0.6, { fill: ROW_LINE });
    });
    this.y += 10;
  }

  private link(x: number, y: number, w: number, h: number, url: string) {
    const { context } = this.doc;
    this.c.page.node.addAnnot(context.register(context.obj({ Type: "Annot", Subtype: "Link", Rect: [x, H - y - h, x + w, H - y], Border: [0, 0, 0], A: { Type: "Action", S: "URI", URI: PDFString.of(url) } })));
  }

  async save(reference: string): Promise<Uint8Array> {
    this.footers(reference);
    return this.doc.save();
  }
}
