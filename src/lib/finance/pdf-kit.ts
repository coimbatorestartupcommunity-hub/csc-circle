import "server-only";
import { readFile } from "node:fs/promises";
import path from "node:path";
import fontkit from "@pdf-lib/fontkit";
import sharp from "sharp";
import { PDFDocument, rgb, type Color, type PDFFont, type PDFImage, type PDFPage } from "pdf-lib";

/**
 * Shared drawing kit for the finance documents (payer receipt, invoice, financial reports).
 *
 * - Real Inter and Poppins fonts are embedded, so the rupee sign and punctuation print exactly as designed.
 * - Coordinates are measured from the TOP-left of the page, like a design file, and converted for pdf-lib.
 * - Kerning and ligatures are switched off so measured widths always equal printed widths (no letter gaps).
 */

export type FontFamily = "inter" | "poppins";

export interface DocFonts {
  regular: PDFFont;
  medium: PDFFont;
  strong: PDFFont;
}

const FONT_FILES: Record<FontFamily, Record<keyof DocFonts, string>> = {
  inter: { regular: "Inter-Regular.ttf", medium: "Inter-Medium.ttf", strong: "Inter-SemiBold.ttf" },
  poppins: { regular: "Poppins-Regular.ttf", medium: "Poppins-Medium.ttf", strong: "Poppins-Bold.ttf" },
};

const PLAIN_TEXT = { calt: false, clig: false, liga: false, rlig: false, dlig: false, ccmp: false, kern: false };
const fontBytes = new Map<string, Promise<Uint8Array>>();

/** Embeds one of the document fonts with kerning and ligatures off, so measured widths equal printed widths. */
export async function embedDocFont(doc: PDFDocument, file: string): Promise<PDFFont> {
  return doc.embedFont(await readFontFile(file), { subset: true, features: PLAIN_TEXT });
}

function readFontFile(name: string): Promise<Uint8Array> {
  let cached = fontBytes.get(name);
  if (!cached) {
    cached = readFile(path.join(process.cwd(), "public", "fonts", "documents", name)).then((b) => new Uint8Array(b));
    fontBytes.set(name, cached);
  }
  return cached;
}

export async function newPdf(family: FontFamily): Promise<{ doc: PDFDocument; fonts: DocFonts }> {
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  const files = FONT_FILES[family];
  const [regular, medium, strong] = await Promise.all(
    (["regular", "medium", "strong"] as const).map(async (key) =>
      embedDocFont(doc, files[key]),
    ),
  );
  return { doc, fonts: { regular, medium, strong } };
}

/** A brand logo as a PNG (the CSC Circle seal by default), optionally flattened to greyscale for black-and-white documents. */
export async function embedLogo(
  doc: PDFDocument,
  grey: boolean,
  px = 240,
  fileName = "csc-circle-seal.png",
): Promise<PDFImage | null> {
  try {
    const file = await readFile(path.join(process.cwd(), "public", "brand", fileName));
    let img = sharp(file).resize(px, px, { fit: "contain", background: "#ffffff" }).flatten({ background: "#ffffff" });
    if (grey) img = img.greyscale();
    return await doc.embedPng(new Uint8Array(await img.png().toBuffer()));
  } catch (err) {
    console.warn("[finance] logo unavailable:", err instanceof Error ? err.message : err);
    return null;
  }
}

export function hex(value: string): Color {
  const n = parseInt(value.replace("#", ""), 16);
  return rgb(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
}

const supported = new WeakMap<PDFFont, Set<number>>();
/** Replaces characters a font cannot draw (for example another script in a name) so output never breaks. */
export function clean(text: string, font: PDFFont): string {
  let set = supported.get(font);
  if (!set) {
    set = new Set(font.getCharacterSet());
    supported.set(font, set);
  }
  let out = "";
  for (const ch of text.normalize("NFC").replace(/[\r\n\t ]+/g, " ")) {
    const cp = ch.codePointAt(0) as number;
    out += set.has(cp) ? ch : "?";
  }
  return out;
}

export function widthOf(text: string, font: PDFFont, size: number): number {
  return font.widthOfTextAtSize(clean(text, font), size);
}

/** Word-wrap to a maximum width. A single word wider than the line is broken by characters. */
export function wrap(text: string, font: PDFFont, size: number, maxWidth: number): string[] {
  const lines: string[] = [];
  for (const paragraph of text.split(/\n/)) {
    let line = "";
    for (const word of paragraph.split(/\s+/).filter(Boolean)) {
      const candidate = line ? `${line} ${word}` : word;
      if (widthOf(candidate, font, size) <= maxWidth) {
        line = candidate;
        continue;
      }
      if (line) lines.push(line);
      let rest = word;
      while (widthOf(rest, font, size) > maxWidth && rest.length > 1) {
        let cut = rest.length - 1;
        while (cut > 1 && widthOf(rest.slice(0, cut), font, size) > maxWidth) cut -= 1;
        lines.push(rest.slice(0, cut));
        rest = rest.slice(cut);
      }
      line = rest;
    }
    lines.push(line);
  }
  return lines.length ? lines : [""];
}

/** Shortens text with an ellipsis so it fits on one line. */
export function fit(text: string, font: PDFFont, size: number, maxWidth: number): string {
  if (widthOf(text, font, size) <= maxWidth) return text;
  let out = text;
  while (out.length > 1 && widthOf(`${out}...`, font, size) > maxWidth) out = out.slice(0, -1);
  return `${out.trimEnd()}...`;
}

/** Draws with top-left based coordinates. `y` is always the text baseline (or the top edge of a shape). */
export class Canvas {
  constructor(
    readonly page: PDFPage,
    readonly height: number,
  ) {}

  text(str: string, x: number, y: number, o: { font: PDFFont; size: number; color: Color }) {
    this.page.drawText(clean(str, o.font), { x, y: this.height - y, size: o.size, font: o.font, color: o.color });
  }

  textRight(str: string, xRight: number, y: number, o: { font: PDFFont; size: number; color: Color }) {
    this.text(str, xRight - widthOf(str, o.font, o.size), y, o);
  }

  textCenter(str: string, xCenter: number, y: number, o: { font: PDFFont; size: number; color: Color }) {
    this.text(str, xCenter - widthOf(str, o.font, o.size) / 2, y, o);
  }

  rect(x: number, y: number, w: number, h: number, o: { fill?: Color; stroke?: Color; strokeWidth?: number }) {
    this.page.drawRectangle({
      x,
      y: this.height - y - h,
      width: w,
      height: h,
      color: o.fill,
      borderColor: o.stroke,
      borderWidth: o.stroke ? (o.strokeWidth ?? 0.5) : 0,
    });
  }

  line(x1: number, y1: number, x2: number, y2: number, color: Color, thickness = 0.5) {
    this.page.drawLine({ start: { x: x1, y: this.height - y1 }, end: { x: x2, y: this.height - y2 }, color, thickness });
  }

  image(img: PDFImage, x: number, y: number, w: number, h: number) {
    this.page.drawImage(img, { x, y: this.height - y - h, width: w, height: h });
  }
}

const IST = "Asia/Kolkata";

/** "20 December 2026" in India time. */
export function fullDate(iso: string | Date): string {
  return new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: IST }).format(new Date(iso));
}

/** "December 5, 2026" in India time. */
export function longDate(iso: string | Date): string {
  return new Intl.DateTimeFormat("en-US", { day: "numeric", month: "long", year: "numeric", timeZone: IST }).format(new Date(iso));
}

/** "19 Dec 2026". */
export function shortDate(iso: string | Date): string {
  return new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: IST }).format(new Date(iso));
}

/** Rupees with Indian digit grouping, e.g. 7990000 -> "₹79,900.00". */
export function inr(paise: number): string {
  const sign = paise < 0 ? "-" : "";
  const abs = Math.abs(Math.round(paise));
  return `${sign}₹${Math.floor(abs / 100).toLocaleString("en-IN")}.${String(abs % 100).padStart(2, "0")}`;
}
