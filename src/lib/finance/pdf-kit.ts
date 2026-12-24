import "server-only";
import "regenerator-runtime/runtime"; // fontkit needs it to shape Tamil letters
import { readFile } from "node:fs/promises";
import path from "node:path";
import fontkit from "@pdf-lib/fontkit";
import sharp from "sharp";
import { PDFDocument, rgb, type Color, type PDFFont, type PDFImage, type PDFPage } from "pdf-lib";

/**
 * Shared drawing kit for every CSC document.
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

/** The Tamil fonts, only when someone in `content` wrote in Tamil. */
export async function tamilFonts(doc: PDFDocument, content: unknown): Promise<{ regular: PDFFont[]; bold: PDFFont[] }> {
  if (!/[\u0b80-\u0bff]/.test(JSON.stringify(content) ?? "")) return { regular: [], bold: [] };
  const [regular, bold] = await Promise.all(["NotoSansTamil-Regular.ttf", "NotoSansTamil-Bold.ttf"].map(async (file) => doc.embedFont(await readFontFile(file), { subset: true })));
  return { regular: [regular], bold: [bold] };
}

export async function newPdf(family: FontFamily, content: unknown): Promise<{ doc: PDFDocument; fonts: DocFonts }> {
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  const files = FONT_FILES[family];
  const [regular, medium, strong] = await Promise.all(
    (["regular", "medium", "strong"] as const).map(async (key) =>
      embedDocFont(doc, files[key]),
    ),
  );
  const tamil = await tamilFonts(doc, content);
  setFallbacks(regular, tamil.regular);
  for (const font of [medium, strong]) setFallbacks(font, tamil.bold);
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

interface FontData {
  letters: Set<number>;
  /** Widths of words at size 1. Kerning is off, so the width of a line is the sum of its words. */
  widths: Map<string, number>;
  /** Fonts for the letters this one does not have, for example Tamil. */
  others: PDFFont[];
}

const fontData = new WeakMap<PDFFont, FontData>();

function dataOf(font: PDFFont): FontData {
  let data = fontData.get(font);
  if (!data) fontData.set(font, (data = { letters: new Set(font.getCharacterSet()), widths: new Map(), others: [] }));
  return data;
}

export function setFallbacks(font: PDFFont, others: PDFFont[]): void {
  dataOf(font).others = others;
}

/** The font that draws a letter: the wanted one, or the first of its substitutes that has it. */
function fontFor(letter: string, font: PDFFont): PDFFont | undefined {
  const code = letter.codePointAt(0) as number;
  const { letters, others } = dataOf(font);
  return letters.has(code) ? font : others.find((other) => dataOf(other).letters.has(code));
}

export function canPrint(letter: string, font: PDFFont): boolean {
  return fontFor(letter, font) !== undefined;
}

/** Emojis are pictures, not letters, and some characters are invisible. */
export const NOT_A_LETTER = /[\p{Extended_Pictographic}\p{Emoji_Modifier}\p{Regional_Indicator}\p{Cc}\p{Cf}\p{Me}\ufe0f]/u;

/** The text as it can be printed: without emojis, and with "?" for a letter that none of the fonts has. */
export function clean(text: string, font: PDFFont): string {
  let out = "";
  for (const letter of text.normalize("NFC").replace(/[\r\n\t\u00a0\u2028\u2029]+/g, " ")) {
    if (canPrint(letter, font)) out += letter;
    else if (!NOT_A_LETTER.test(letter)) out += "?";
  }
  return out;
}

/** Clean text in pieces, each with the font that draws it. */
export function fontRuns(text: string, font: PDFFont): { text: string; font: PDFFont }[] {
  const runs: { text: string; font: PDFFont }[] = [];
  for (const letter of text) {
    const used = fontFor(letter, font) ?? font;
    const last = runs[runs.length - 1];
    if (last?.font === used) last.text += letter;
    else runs.push({ text: letter, font: used });
  }
  return runs;
}

export function widthOf(text: string, font: PDFFont, size: number): number {
  const { widths } = dataOf(font);
  let total = 0;
  for (const part of clean(text, font).split(/( )/)) {
    let width = widths.get(part);
    if (width === undefined) widths.set(part, (width = fontRuns(part, font).reduce((sum, run) => sum + run.font.widthOfTextAtSize(run.text, 1), 0)));
    total += width;
  }
  return total * size;
}

/** Word-wrap to a maximum width. A word wider than the line, such as a web address, is broken, if possible after a mark like "@" or "/". */
export function wrap(text: string, font: PDFFont, size: number, maxWidth: number): string[] {
  const lines: string[] = [];
  const space = widthOf(" ", font, size);
  for (const paragraph of text.split(/\n/)) {
    let line = "";
    let used = 0;
    for (const word of paragraph.split(/\s+/).filter(Boolean)) {
      const width = widthOf(word, font, size);
      if (used + (line ? space : 0) + width <= maxWidth) {
        used += (line ? space : 0) + width;
        line = line ? `${line} ${word}` : word;
        continue;
      }
      if (line) lines.push(line);
      line = word;
      used = width;
      while (used > maxWidth) {
        const letters = [...line];
        let part = "";
        while (letters.length && widthOf(part + letters[0], font, size) <= maxWidth) part += letters.shift();
        if (!part) break;
        const stop = Math.max(...["@", ".", "/", "-", "_", "?", "&"].map((mark) => part.lastIndexOf(mark)));
        if (stop > part.length * 0.4) {
          letters.unshift(...part.slice(stop + 1));
          part = part.slice(0, stop + 1);
        }
        lines.push(part);
        line = letters.join("");
        used = widthOf(line, font, size);
      }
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
    let cx = x;
    for (const run of fontRuns(clean(str, o.font), o.font)) {
      this.page.drawText(run.text, { x: cx, y: this.height - y, size: o.size, font: run.font, color: o.color });
      cx += widthOf(run.text, run.font, o.size);
    }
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
