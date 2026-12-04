import "server-only";
import { readFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { PDFDocument, rgb, StandardFonts, type PDFFont } from "pdf-lib";
import { ISSUER } from "@/lib/finance/issuer";
import { formatMinorCurrency, minorUnitsToIndianRupeesWords, sanitizeWinAnsi } from "@/lib/finance/money-words";
import type { ReceiptInput } from "@/lib/finance/event-report";

/**
 * Payment receipt sent to each attendee.
 *
 * This follows the LIT engineering kit's black-and-white payment receipt
 * (document-studio/bw-printables/typescript/bw-payment-receipt-pdf.ts): pure white paper, #000000 ink, built-in
 * Helvetica, a bordered PAID stamp, a solid black ledger header, hairline rows, the Total / Paid / Balance block
 * and the amount in words. The only additions are the CSC logo (in greyscale, top right), the event details and
 * the Udyam / no-GST note.
 */
const BLACK = rgb(0, 0, 0);
const CHARCOAL = rgb(0.24, 0.27, 0.32);
const HAIRLINE = rgb(0.82, 0.82, 0.82);
const WHITE = rgb(1, 1, 1);

const PAGE_W = 595.28;
const PAGE_H = 841.89;
const MARGIN = 40;
const CONTENT_W = PAGE_W - MARGIN * 2;

const istDate = (iso: string | Date) =>
  new Date(iso).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", day: "2-digit", month: "short", year: "numeric" });
const istDateTime = (iso: string | Date) =>
  new Date(iso).toLocaleString("en-IN", {
    timeZone: "Asia/Kolkata", day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: true,
  });

/** Cuts text with "..." so it never runs into the next column. */
function fit(text: string, font: PDFFont, size: number, maxWidth: number): string {
  let t = sanitizeWinAnsi(text);
  if (font.widthOfTextAtSize(t, size) <= maxWidth) return t;
  while (t.length > 1 && font.widthOfTextAtSize(`${t}...`, size) > maxWidth) t = t.slice(0, -1);
  return `${t.trimEnd()}...`;
}

function wrapLines(text: string, font: PDFFont, size: number, maxWidth: number): string[] {
  const lines: string[] = [];
  let line = "";
  for (const word of sanitizeWinAnsi(text).split(/\s+/).filter(Boolean)) {
    const next = line ? `${line} ${word}` : word;
    if (font.widthOfTextAtSize(next, size) <= maxWidth) line = next;
    else {
      if (line) lines.push(line);
      line = word;
    }
  }
  if (line) lines.push(line);
  return lines.length ? lines : [""];
}

async function greyscaleLogo(doc: PDFDocument) {
  try {
    const raw = await readFile(path.join(process.cwd(), "public", "brand", "csc-circle-seal.png"));
    const png = await sharp(raw).resize(200, 200, { fit: "inside" }).flatten({ background: "#ffffff" }).greyscale().png().toBuffer();
    return await doc.embedPng(new Uint8Array(png));
  } catch (err) {
    console.warn("[receipt] logo could not be loaded:", err instanceof Error ? err.message : err);
    return null;
  }
}

export async function buildReceiptPdf(r: ReceiptInput): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.setTitle("Payment Receipt");
  doc.setAuthor(ISSUER.name);
  doc.setCreator("Coimbatore Startup Community");
  const fontRegular = await doc.embedFont(StandardFonts.Helvetica);
  const fontBold = await doc.embedFont(StandardFonts.HelveticaBold);
  const logo = await greyscaleLogo(doc);

  const page = doc.addPage([PAGE_W, PAGE_H]);
  let y = PAGE_H - 44;
  const text = (t: string, x: number, ypos: number, size: number, f = fontRegular, c = BLACK) =>
    page.drawText(sanitizeWinAnsi(t), { x, y: ypos, size, font: f, color: c });

  const amountMinor = r.amountPaise;
  const paidAt = r.paidAt ?? new Date().toISOString();

  // Header: title left; greyscale logo top right with the bordered PAID stamp beside it
  text("PAYMENT RECEIPT", MARGIN, y, 20, fontBold);
  const logoSize = 44;
  if (logo) page.drawImage(logo, { x: PAGE_W - MARGIN - logoSize, y: PAGE_H - 24 - logoSize, width: logoSize, height: logoSize });
  const stampW = 118;
  const stampX = PAGE_W - MARGIN - (logo ? logoSize + 14 : 0) - stampW;
  page.drawRectangle({ x: stampX, y: y - 8, width: stampW, height: 26, borderColor: BLACK, borderWidth: 1.5 });
  text("PAID · VERIFIED", stampX + 14, y + 1, 9, fontBold);

  y -= 26;
  text(`Receipt No: ${r.orderReference}   |   Date: ${istDate(paidAt)}`, MARGIN, y, 8.5, fontRegular, CHARCOAL);
  y -= 16;
  page.drawLine({ start: { x: MARGIN, y }, end: { x: PAGE_W - MARGIN, y }, thickness: 1.5, color: BLACK });
  y -= 22;

  // Issued by / received from
  const rightX = MARGIN + 280;
  text("ISSUED BY", MARGIN, y, 8, fontBold, CHARCOAL);
  text("RECEIVED FROM", rightX, y, 8, fontBold, CHARCOAL);
  y -= 13;
  text(ISSUER.name, MARGIN, y, 10, fontBold);
  text(fit(r.payerName, fontBold, 10, PAGE_W - MARGIN - rightX), rightX, y, 10, fontBold);
  y -= 12;
  text(ISSUER.address, MARGIN, y, 8.5, fontRegular, CHARCOAL);
  text(fit(r.payerEmail, fontRegular, 8.5, PAGE_W - MARGIN - rightX), rightX, y, 8.5, fontRegular, CHARCOAL);
  y -= 11;
  text(`Udyam Registration: ${ISSUER.udyam}`, MARGIN, y, 8.5, fontRegular, CHARCOAL);
  y -= 26;

  // Event
  text("EVENT", MARGIN, y, 8, fontBold, CHARCOAL);
  y -= 13;
  for (const line of wrapLines(r.eventTitle, fontBold, 10, CONTENT_W)) {
    text(line, MARGIN, y, 10, fontBold);
    y -= 12;
  }
  const details = [istDateTime(r.eventStartsAt) + " IST", r.venue, `${r.attendeeCount} ${r.attendeeCount === 1 ? "attendee" : "attendees"}`].filter(Boolean).join("   |   ");
  for (const line of wrapLines(details, fontRegular, 8.5, CONTENT_W)) {
    text(line, MARGIN, y, 8.5, fontRegular, CHARCOAL);
    y -= 11;
  }
  y -= 15;

  // Solid black transaction ledger header
  page.drawRectangle({ x: MARGIN, y: y - 18, width: CONTENT_W, height: 22, color: BLACK });
  text("PAYMENT DATE", MARGIN + 8, y - 11, 8.5, fontBold, WHITE);
  text("METHOD", MARGIN + 125, y - 11, 8.5, fontBold, WHITE);
  text("PAYMENT ID", MARGIN + 215, y - 11, 8.5, fontBold, WHITE);
  text("AMOUNT", PAGE_W - MARGIN - 75, y - 11, 8.5, fontBold, WHITE);
  y -= 24;

  const method = (r.paymentMethod ?? "online").toUpperCase();
  text(istDate(paidAt), MARGIN + 8, y - 11, 8.5);
  text(fit(method, fontRegular, 8.5, 82), MARGIN + 125, y - 11, 8.5);
  text(fit(r.razorpayPaymentId ?? "-", fontBold, 8.5, 160), MARGIN + 215, y - 11, 8.5, fontBold);
  text(formatMinorCurrency(amountMinor), PAGE_W - MARGIN - 75, y - 11, 8.5, fontBold);
  page.drawLine({ start: { x: MARGIN, y: y - 19 }, end: { x: PAGE_W - MARGIN, y: y - 19 }, thickness: 0.5, color: HAIRLINE });
  y -= 22;

  // Totals
  y -= 18;
  const sumX = PAGE_W - MARGIN - 210;
  const valX = PAGE_W - MARGIN - 80;
  text("Total Payable:", sumX, y, 9, fontRegular, CHARCOAL);
  text(formatMinorCurrency(amountMinor), valX, y, 9);
  y -= 15;
  text("Amount Paid:", sumX, y, 9.5, fontBold);
  text(formatMinorCurrency(amountMinor), valX, y, 9.5, fontBold);
  y -= 15;
  text("Balance Due:", sumX, y, 9, fontBold);
  text(formatMinorCurrency(0), valX, y, 9, fontBold);

  y -= 24;
  for (const line of wrapLines(`Received in Words: ${minorUnitsToIndianRupeesWords(amountMinor)}`, fontBold, 8, CONTENT_W)) {
    text(line, MARGIN, y, 8, fontBold, CHARCOAL);
    y -= 11;
  }

  // Notes
  y -= 14;
  page.drawLine({ start: { x: MARGIN, y }, end: { x: PAGE_W - MARGIN, y }, thickness: 0.5, color: HAIRLINE });
  y -= 14;
  const notes = [
    ISSUER.taxNote,
    "The entry fee includes food. This is a computer-generated receipt and needs no signature.",
    "The event is organised jointly by Coimbatore Startup Community, Rotaract Club of Coimbatore Texcity and She Builds Coimbatore.",
  ];
  for (const note of notes) {
    for (const line of wrapLines(note, fontRegular, 8, CONTENT_W)) {
      text(line, MARGIN, y, 8, fontRegular, CHARCOAL);
      y -= 11;
    }
  }

  // Footer
  page.drawLine({ start: { x: MARGIN, y: 52 }, end: { x: PAGE_W - MARGIN, y: 52 }, thickness: 0.5, color: HAIRLINE });
  text("Connect • Build • Grow   |   Coimbatore Startup Community   |   Powered by Logic Intelligence Technologies", MARGIN, 40, 7.5, fontRegular, CHARCOAL);

  return doc.save();
}
