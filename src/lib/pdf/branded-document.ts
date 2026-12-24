import "server-only";
import { readFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { degrees, setCharacterSpacing, type Color, type PDFDocument, type PDFFont, type PDFImage } from "pdf-lib";
import { createAdminClient } from "@/lib/supabase/admin";
import { canPrint, Canvas, clean, embedDocFont, fontRuns, hex, NOT_A_LETTER, setFallbacks, tamilFonts, widthOf } from "@/lib/finance/pdf-kit";

/**
 * The approved CSC document design, shared by the financial reports and the agreements: A4, partner logos at the top
 * left, the Technology Partner logo at the top right, navy section headings with a rule, and the footer with the page
 * number. Every distance was measured from the approved report, in points from the top left of the page.
 */

export const W = 594.96;
export const H = 841.92;
export const L = 42.75;
export const R = 552.75;
export const CW = R - L;
export const TOP = 100.5;
export const BOTTOM = 776;

export const NAVY = hex("#0b2a5b");
export const INK = hex("#1b2433");
export const MUTED = hex("#6b7686");
export const GREY = hex("#4a5568");
export const RED = hex("#b3261e");
export const WHITE = hex("#ffffff");
export const BAND = hex("#f3f5fa");
export const BOX = hex("#fafbfd");
export const EDGE = hex("#e1e5ee");
export const EDGE_STRONG = hex("#cfd5e1");
export const ROW_LINE = hex("#e8ebf2");
export const LOGO_RING = hex("#d9dee8");

export interface DocumentFonts {
  regular: PDFFont;
  semi: PDFFont;
  bold: PDFFont;
  title: PDFFont;
  brand: PDFFont;
  brandSemi: PDFFont;
}

export interface Style {
  font: PDFFont;
  size: number;
  color: Color;
  /** Extra space after every letter. */
  spacing?: number;
  slant?: boolean;
}

export interface Logo {
  image: PDFImage | null;
  initials: string;
}

/**
 * Inter, Poppins and Montserrat, as used in every CSC document. When someone in `content` wrote in Tamil, a Tamil font
 * is added; `symbols` also adds a font for rare signs and other alphabets, for documents with long free text.
 */
export async function loadDocumentFonts(doc: PDFDocument, content: unknown, symbols = false): Promise<DocumentFonts> {
  const [regular, semi, bold, title, brand, brandSemi] = await Promise.all(
    ["Inter-Regular.ttf", "Inter-SemiBold.ttf", "Inter-Bold.ttf", "Poppins-Bold.ttf", "Montserrat-Medium.ttf", "Montserrat-SemiBold.ttf"]
      .map((file) => embedDocFont(doc, file)),
  );
  const everything = JSON.stringify(content) ?? "";
  const extra = async (...file: string[]) => doc.embedFont(await readFile(path.join(process.cwd(), ...file)), { subset: true });
  const tamil = await tamilFonts(doc, content);
  const more = [tamil.regular, tamil.bold];
  if (symbols && [...new Set(everything)].some((letter) => !canPrint(letter, regular) && !NOT_A_LETTER.test(letter))) {
    more[0].push(await extra("node_modules", "dejavu-fonts-ttf", "ttf", "DejaVuSans.ttf"));
    more[1].push(await extra("node_modules", "dejavu-fonts-ttf", "ttf", "DejaVuSans-Bold.ttf"));
  }
  setFallbacks(regular, more[0]);
  setFallbacks(brand, [regular, ...more[0]]);
  for (const font of [semi, bold]) setFallbacks(font, more[1]);
  for (const font of [title, brandSemi]) setFallbacks(font, [bold, ...more[1]]);
  return { regular, semi, bold, title, brand, brandSemi };
}

export function spacedWidth(text: string, s: Style): number {
  return widthOf(text, s.font, s.size) + (s.spacing ?? 0) * [...clean(text, s.font)].length;
}

/** Draws the parts that every page and every CSC document share. */
export class BrandedDocument {
  c!: Canvas;
  y = TOP;
  readonly pages: Canvas[] = [];

  constructor(
    readonly doc: PDFDocument,
    readonly f: DocumentFonts,
    readonly partnerLogos: Logo[],
    readonly lit: Logo,
  ) {
    this.newPage();
  }

  /** An empty page. Documents with their own page header start from this. */
  protected startPage() {
    this.c = new Canvas(this.doc.addPage([W, H]), H);
    this.pages.push(this.c);
  }

  newPage() {
    this.startPage();
    this.partnerLogos.forEach((logo, i) => this.logo(logo, 43.1 + i * 52.15, 40.1, 44.4));
    this.logo(this.lit, 469.9, 40.1, 47.2);
    this.centred("TECHNOLOGY PARTNER", 493.2, 98.2, { font: this.f.brandSemi, size: 6.375, color: NAVY, spacing: 1.65 });
    this.y = TOP;
  }

  ensure(height: number) {
    if (this.y + height > BOTTOM) this.newPage();
  }

  /** Space above a section heading. */
  protected headingGap(): number {
    return 14.3;
  }

  text(str: string, x: number, y: number, s: Style) {
    const page = this.c.page;
    if (s.spacing) page.pushOperators(setCharacterSpacing(s.spacing));
    let cx = x;
    for (const run of fontRuns(clean(str, s.font), s.font)) {
      page.drawText(run.text, {
        x: cx, y: H - y, size: s.size, font: run.font, color: s.color, ...(s.slant ? { ySkew: degrees(12) } : {}),
      });
      cx += spacedWidth(run.text, { ...s, font: run.font });
    }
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
    if (this.y + 20.3 + this.headingGap() + (lines.length - 1) * 12.5 + keep > BOTTOM) this.newPage();
    this.y += this.y === TOP ? 9 : this.headingGap();
    lines.forEach((line, i) => this.text(line, L, this.y + 9 + i * 12.5, style));
    this.y += 14.3 + (lines.length - 1) * 12.5;
    this.c.rect(L, this.y, CW, 1.5, { fill: NAVY });
    this.y += 6;
  }

  protected wrapSpaced(text: string, s: Style, max: number): string[] {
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

  /** The footer of every page. `left` prints a short text, such as a reference number, at the left edge. */
  footers(left?: string) {
    this.pages.forEach((c, i) => {
      this.c = c;
      c.rect(L, 782.25, CW, 0.75, { fill: EDGE });
      this.logo(this.lit, 285.4, 787.1, 24.7);
      this.centred("Powered by Logic Intelligence Technologies", 297.6, 819, { font: this.f.brandSemi, size: 5.625, color: NAVY, spacing: 0.6 });
      if (left) this.text(left, L, 819, { font: this.f.regular, size: 6, color: MUTED });
      this.right(`Page ${i + 1} of ${this.pages.length}`, R, 819, { font: this.f.regular, size: 6, color: MUTED });
    });
  }
}

function initialsOf(name: string): string {
  return name.split(/\s+/).filter((w) => /^[a-z0-9]/i.test(w)).slice(0, 2).map((w) => w[0].toUpperCase()).join("") || "?";
}

/** A round logo: a built-in one ("builtin:lit"), one from the public brand folder, or an uploaded one. Initials when it cannot be read. */
export async function loadLogo(doc: PDFDocument, name: string, logo: string | Buffer | null): Promise<Logo> {
  const initials = initialsOf(name);
  if (!logo) return { image: null, initials };
  try {
    let bytes: Buffer;
    const builtin = typeof logo === "string" ? /^builtin:([a-z0-9-]+)$/.exec(logo) : null;
    if (builtin) {
      bytes = await readFile(path.join(process.cwd(), "public", "brand", "documents", `${builtin[1]}.png`));
    } else {
      let source: Buffer;
      if (typeof logo !== "string") {
        source = logo;
      } else if (/^\/brand\/[a-z0-9-]+\.png$/.test(logo)) {
        source = await readFile(path.join(process.cwd(), "public", "brand", path.basename(logo)));
      } else {
        const { data, error } = await createAdminClient().storage.from("member-portraits").download(logo);
        if (error || !data) throw new Error(error?.message ?? "empty download");
        source = Buffer.from(await data.arrayBuffer());
      }
      const size = 280;
      const circle = Buffer.from(`<svg width="${size}" height="${size}"><circle cx="${size / 2}" cy="${size / 2}" r="${size / 2}"/></svg>`);
      const { width = size, height = size } = await sharp(source).metadata();
      const ratio = width / height;
      // Round and square artwork fills the circle. A wide or tall logo is made small enough to fit in with its corners.
      const inner = ratio > 1.25 || ratio < 0.8 ? Math.round((size * Math.max(ratio, 1)) / Math.sqrt(1 + ratio * ratio) * 0.94) : size;
      const side = Math.floor((size - inner) / 2);
      bytes = await sharp(source)
        .resize(inner, inner, { fit: "contain", background: { r: 255, g: 255, b: 255, alpha: 0 } })
        .extend({ top: side, left: side, bottom: size - inner - side, right: size - inner - side, background: "#ffffff" })
        .flatten({ background: "#ffffff" })
        .composite([{ input: circle, blend: "dest-in" }])
        .png()
        .toBuffer();
    }
    return { image: await doc.embedPng(new Uint8Array(bytes)), initials };
  } catch (err) {
    console.warn("[pdf] logo unavailable:", name, err instanceof Error ? err.message : err);
    return { image: null, initials };
  }
}
