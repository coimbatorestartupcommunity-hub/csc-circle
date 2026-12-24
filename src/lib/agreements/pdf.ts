import "server-only";
import { readFile } from "node:fs/promises";
import path from "node:path";
import fontkit from "@pdf-lib/fontkit";
import QRCode from "qrcode";
import { PDFDocument, type PDFFont, type PDFImage } from "pdf-lib";
import { formatIndianDate, formatLongDate, formatSignedTime } from "@/lib/agreements/dates";
import { emphasise, splitClause } from "@/lib/agreements/emphasis";
import type { AgreementSection } from "@/lib/agreements/templates";
import { fullDate, hex, widthOf, wrap } from "@/lib/finance/pdf-kit";
import {
  BAND, BOX, BrandedDocument, CW, EDGE, EDGE_STRONG, GREY, INK, L, loadDocumentFonts, loadLogo, MUTED, NAVY, R, ROW_LINE, TOP, WHITE,
  type DocumentFonts, type Logo, type Style,
} from "@/lib/pdf/branded-document";

/**
 * The PDF of an agreement, in the same design as the financial reports: logos at the top of every page, a centred
 * title, the two parties, key facts, numbered clauses with the important words in bold, the signatures with their
 * certificate, and a record of every change made after signing.
 */

export interface AgreementPdfInput {
  referenceCode: string;
  title: string;
  eyebrow: string;
  subtitle: string;
  effectiveDate: string;
  durationLabel: string;
  recipientName: string;
  recipientRole: string;
  recipientOrg: string;
  recipientEmail: string;
  cscSignatoryName: string;
  cscSignatoryRole: string;
  sections: AgreementSection[];
  status: string;
  /** Only for event agreements. */
  event?: { name: string; date: string; venue: string } | null;
  /** The second party is a person who signs for themselves, such as a speaker. */
  signsAsPerson?: boolean;
  /** The logos beside the CSC logo: the second party first, then the other organisers. */
  partnerLogos?: { name: string; logo: string | Buffer | null }[];
  /** When CSC sent the agreement for signing. */
  issuedAt?: string | null;
  signedName?: string | null;
  signedEmail?: string | null;
  signedRole?: string | null;
  signedOrg?: string | null;
  signedAt?: string | null;
  /** How many sections the signer accepted one by one, if this was recorded. */
  acceptedSections?: number | null;
  documentHash?: string | null;
  /** Changes made after signing, oldest first. */
  amendments?: { number: number; amendedAt: string; confirmedBy: string; changes: string[]; replacedHash: string | null }[];
  /** Set for the text as it was signed, when a newer text has replaced it. */
  supersededAt?: string | null;
}

const COMMUNITY = "Coimbatore Startup Community";
const VERIFY_PAGE = "csc.logicintelligencetechnologies.in/agreements/verify";
const SIGNATURE_INK = hex("#1e3a8a");

/** Clause text: large enough to read comfortably on a printed A4 page. */
const BODY = 8.4;
const LINE = 12.4;
const TEXT_X = 72;
const TEXT_RIGHT = R - 4.5;

type Segment = { text: string; font: PDFFont };
type Word = Segment[];

/** "Chief Technology Officer (CTO), Coimbatore Startup Community" without the community, which is printed anyway. */
const shortRole = (role: string) => role.replace(/,\s*Coimbatore Startup Community$/i, "");

/** "27 November 2026, 4:11:13 am IST (2026-11-26 22:41:13 UTC)" */
function exactTime(iso: string): string {
  return `${formatSignedTime(iso, true)} (${new Date(iso).toISOString().slice(0, 19).replace("T", " ")} UTC)`;
}

class AgreementDocument extends BrandedDocument {
  constructor(doc: PDFDocument, f: DocumentFonts, logos: Logo[], lit: Logo, readonly script: PDFFont, readonly names: string[]) {
    super(doc, f, logos, lit);
  }

  /** Breaks text with bold parts into lines. Every word keeps its own font. */
  rich(parts: { text: string; strong: boolean }[], size: number, width: number, first = 0): Word[][] {
    const space = widthOf(" ", this.f.regular, size);
    const words: Word[] = [];
    let open = false;
    for (const part of parts) {
      const font = part.strong ? this.f.bold : this.f.regular;
      part.text.split(/(\s+)/).forEach((piece) => {
        if (!piece) return;
        if (/^\s+$/.test(piece)) { open = false; return; }
        if (open) words[words.length - 1].push({ text: piece, font });
        else words.push([{ text: piece, font }]);
        open = true;
      });
    }
    const measure = (word: Word) => word.reduce((sum, s) => sum + widthOf(s.text, s.font, size), 0);
    const lines: Word[][] = [[]];
    let used = first;
    for (const word of words.flatMap((w) => (measure(w) <= width ? [w] : this.breakLong(w, size, width)))) {
      const w = measure(word);
      const gap = used > 0 ? space : 0;
      if (used > 0 && used + gap + w > width) {
        lines.push([word]);
        used = w;
      } else {
        lines[lines.length - 1].push(word);
        used += gap + w;
      }
    }
    return lines;
  }

  /** A word that is wider than the line, such as a long address, is broken into pieces. */
  private breakLong(word: Word, size: number, width: number): Word[] {
    return word.flatMap((s) => wrap(s.text, s.font, size, width).map((text) => [{ text, font: s.font }]));
  }

  drawLine(words: Word[], x: number, y: number, size: number, color = INK) {
    const space = widthOf(" ", this.f.regular, size);
    let cx = x;
    words.forEach((word, index) => {
      if (index > 0) cx += space;
      for (const s of word) {
        this.text(s.text, cx, y, { font: s.font, size, color });
        cx += widthOf(s.text, s.font, size);
      }
    });
  }

  layoutClause(clause: string) {
    const { number, title, body } = splitClause(clause);
    const parts = [...(title ? [{ text: `${title} `, strong: true }] : []), ...emphasise(body, this.names)];
    const x = number ? TEXT_X : 47.25;
    const lines = this.rich(parts, BODY, TEXT_RIGHT - x);
    return { number, x, lines, height: lines.length * LINE + 9.6 };
  }

  clause(layout: ReturnType<AgreementDocument["layoutClause"]>) {
    const { number, x, lines, height } = layout;
    this.ensure(height);
    if (this.y === TOP) this.y += 8.5;
    const base = this.y + 13.1;
    if (number) this.text(number, 47.25, base, { font: this.f.bold, size: BODY, color: NAVY });
    lines.forEach((line, i) => this.drawLine(line, x, base + i * LINE, BODY));
    this.y += height;
    this.c.rect(L, this.y - 0.75, CW, 0.75, { fill: ROW_LINE });
  }

  /** A paragraph with bold parts. */
  paragraph(parts: { text: string; strong: boolean }[], size = 7.5, leading = 10.9, color = INK) {
    const lines = this.rich(parts, size, CW);
    this.ensure(lines.length * leading);
    lines.forEach((line, i) => this.drawLine(line, L, this.y + 8 + i * leading, size, color));
    this.y += lines.length * leading;
  }

  /** A line of small print that must not be missed. */
  notice(lead: string, text: string) {
    const lines = this.rich([{ text: `${lead} `, strong: true }, ...emphasise(text)], 7.875, CW - 24);
    const h = lines.length * 11.4 + 11;
    this.c.rect(L, this.y, CW, h, { fill: BAND });
    this.c.rect(L, this.y, 2.25, h, { fill: NAVY });
    lines.forEach((line, i) => this.drawLine(line, L + 13, this.y + 14 + i * 11.4, 7.875));
    this.y += h;
  }

  /** Rows with a small label on the left and a value on the right, as in the certificate. */
  facts(rows: [label: string, value: string][], right = R) {
    for (const [label, value] of rows) {
      const lines = wrap(value, this.f.regular, 7.5, right - 158);
      const h = lines.length * 10.6 + 6.4;
      this.ensure(h);
      this.text(label, 52.5, this.y + 11.2, { font: this.f.regular, size: 7.125, color: MUTED });
      lines.forEach((line, i) => this.text(line, 150, this.y + 11.2 + i * 10.6, { font: this.f.semi, size: 7.5, color: INK }));
      this.y += h;
      this.c.rect(L, this.y - 0.75, CW, 0.75, { fill: ROW_LINE });
    }
  }
}

/** The largest size at which a text fits on one line. */
function fitSize(text: string, font: PDFFont, size: number, smallest: number, width: number): number {
  let result = size;
  while (result > smallest && widthOf(text, font, result) > width) result -= 0.125;
  return result;
}

const SIGNATURE_BOX = 124;

interface Signature {
  party: string;
  name: string;
  role: string;
  date: string;
  /** Drawn as handwriting. */
  signature?: string;
  /** Shown instead of a signature. */
  hint?: string;
}

function signatureBox(r: AgreementDocument, x: number, s: Signature) {
  const w = 245.3;
  const mid = x + w / 2;
  r.box(x, r.y, w, SIGNATURE_BOX, { stroke: EDGE_STRONG });
  const party = wrap(s.party, r.f.bold, 8.25, w - 20).slice(0, 2);
  party.forEach((line, i) => r.centred(line, mid, r.y + 18 - (party.length - 1) * 4.6 + i * 10, { font: r.f.bold, size: 8.25, color: NAVY }));
  if (s.signature) {
    const size = fitSize(s.signature, r.script, 25, 13, w - 50);
    r.centred(s.signature, mid, r.y + 52, { font: r.script, size, color: SIGNATURE_INK });
  } else if (s.hint) r.centred(s.hint, mid, r.y + 50, { font: r.f.regular, size: 7.125, color: GREY, slant: true });
  r.c.rect(x + 22.9, r.y + 59, w - 45.8, 0.75, { fill: INK });
  r.centred("SIGNATURE", mid, r.y + 67.4, { font: r.f.regular, size: 5.25, color: MUTED, spacing: 0.75 });
  r.centred(s.name, mid, r.y + 83, { font: r.f.bold, size: 8.25, color: INK });
  const role = fitSize(s.role, r.f.regular, 7.5, 6, w - 20);
  r.centred(s.role, mid, r.y + 94, { font: r.f.regular, size: role, color: INK });
  const small: Style = { font: r.f.regular, size: 6.75, color: MUTED };
  r.centred(s.date ? `Date: ${s.date}   ·   Place: Coimbatore` : "Date: ____ / ____ / ________", mid, r.y + 109, small);
}

export async function generateAgreementPdf(input: AgreementPdfInput): Promise<Buffer> {
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  const isSigned = Boolean(input.signedAt && input.documentHash);
  const amendments = input.amendments ?? [];
  const lastAmendment = amendments.at(-1);
  // In a leadership charter the second party is the person, not the community itself.
  const isOwnTeam = input.recipientOrg.trim().toLowerCase() === COMMUNITY.toLowerCase();
  const signsAsPerson = isOwnTeam || Boolean(input.signsAsPerson);
  const secondParty = signsAsPerson ? input.recipientName : input.recipientOrg || input.recipientName;
  const role = shortRole(input.recipientRole);

  const [fonts, script, partnerLogos, lit, qr] = await Promise.all([
    loadDocumentFonts(doc, { ...input, partnerLogos: undefined }),
    // Embedded whole: pdf-lib loses letters of this font when it is reduced to the letters in use.
    readFile(path.join(process.cwd(), "public", "fonts", "agreements", "Caveat.ttf")).then((bytes) => doc.embedFont(new Uint8Array(bytes), { features: { calt: false, liga: false, clig: false, rlig: false, dlig: false, ccmp: false, kern: false } })),
    Promise.all([{ name: COMMUNITY, logo: "builtin:csc" as string | Buffer | null }, ...(input.partnerLogos ?? [])].slice(0, 6).map((p) => loadLogo(doc, p.name, p.logo))),
    loadLogo(doc, "Logic Intelligence Technologies", "builtin:lit"),
    isSigned ? QRCode.toBuffer(`https://${VERIFY_PAGE}?code=${input.documentHash}`, { margin: 0, width: 300, color: { dark: "#0b2a5b", light: "#ffffff" } }).then((png): Promise<PDFImage> => doc.embedPng(new Uint8Array(png))) : null,
  ]);
  const names = [secondParty, input.recipientName, input.signedName ?? "", input.cscSignatoryName, input.event?.name ?? "", ...(input.partnerLogos ?? []).map((p) => p.name)];
  const r = new AgreementDocument(doc, fonts, partnerLogos, lit, script, names);
  const { f } = r;

  // Title ---------------------------------------------------------------------------------------------------------------
  const title = (input.title || "Agreement").toUpperCase();
  let titleStyle: Style = { font: f.title, size: 16.5, color: NAVY, spacing: 1.5 };
  const titleWidth = (size: number, spacing: number) => widthOf(title, f.title, size) + spacing * title.length;
  while (titleStyle.size > 12.5 && titleWidth(titleStyle.size, titleStyle.spacing ?? 0) > CW) titleStyle = { ...titleStyle, size: titleStyle.size - 0.25, spacing: (titleStyle.spacing ?? 0) - 0.04 };
  const titleLines = titleWidth(titleStyle.size, titleStyle.spacing ?? 0) > CW ? wrap(title, f.title, titleStyle.size, CW - 90) : [title];
  titleLines.forEach((line, i) => r.centred(line, 297.6, 127.5 + i * 19, titleStyle));
  const drop = (titleLines.length - 1) * 19;
  if (input.subtitle) r.centred(input.subtitle, 297.6, 144 + drop, { font: f.brand, size: fitSize(input.subtitle, f.brand, 7.5, 5.5, CW - 40), color: GREY, spacing: 0.75 });
  r.y = 157 + drop;

  // Parties -------------------------------------------------------------------------------------------------------------
  const label: Style = { font: f.semi, size: 5.625, color: MUTED, spacing: 0.975 };
  const parties = [
    { x: 43.1, label: "FIRST PARTY", name: COMMUNITY, lines: [`Represented by ${input.cscSignatoryName}`, shortRole(input.cscSignatoryRole), "Coimbatore, Tamil Nadu, India"] },
    { x: 306.4, label: "SECOND PARTY", name: secondParty, lines: signsAsPerson ? [role, isOwnTeam ? "" : input.recipientOrg, input.recipientEmail] : [`Represented by ${input.recipientName}`, role, input.recipientEmail] },
  ].map((p) => ({ ...p, title: wrap(p.name, f.bold, 8.25, 227), lines: p.lines.filter(Boolean).flatMap((line) => wrap(line, f.regular, 7.5, 227)) }));
  const partyH = 23.5 + Math.max(...parties.map((p) => p.title.length * 11.6 + p.lines.length * 10.8));
  for (const p of parties) {
    r.box(p.x, r.y, 246, partyH, { fill: BOX, stroke: EDGE });
    r.text(p.label, p.x + 9.4, r.y + 13, label);
    p.title.forEach((line, i) => r.text(line, p.x + 9.4, r.y + 26.5 + i * 11.6, { font: f.bold, size: 8.25, color: INK }));
    p.lines.forEach((line, i) => r.text(line, p.x + 9.4, r.y + 26.5 + p.title.length * 11.6 + i * 10.8, { font: f.regular, size: 7.5, color: INK }));
  }
  r.y += partyH + 12;

  // Event, or the subject of the agreement --------------------------------------------------------------------------------
  const subject = input.event?.name || input.eyebrow;
  if (subject) {
    const subjectLines = wrap(subject, f.title, 11.25, CW - 50);
    const bandH = 41.6 + (subjectLines.length - 1) * 15;
    const cells = input.event ? [["DATE AND TIME", input.event.date], ["VENUE", input.event.venue]].map(([k, v]) => ({ k, lines: wrap(v || "To be confirmed", f.semi, 8.25, 235) })) : [];
    const cellH = cells.length ? 36.4 + (Math.max(...cells.map((c) => c.lines.length)) - 1) * 11 : 0;
    r.box(43.1, r.y, 509.3, bandH, { fill: BAND, topOnly: cells.length > 0 });
    r.box(43.1, r.y, 509.3, bandH + cellH, { stroke: EDGE_STRONG });
    r.centred(input.event ? "EVENT" : "SUBJECT", 297.6, r.y + 13.1, label);
    subjectLines.forEach((line, i) => r.centred(line, 297.6, r.y + 30.3 + i * 15, { font: f.title, size: 11.25, color: NAVY, spacing: 0.225 }));
    if (cells.length) {
      r.c.rect(43.5, r.y + bandH, 508.5, 0.75, { fill: EDGE_STRONG });
      r.c.rect(297.8, r.y + bandH, 0.75, cellH, { fill: EDGE_STRONG });
      cells.forEach(({ k, lines }, i) => {
        const mid = i === 0 ? 170.4 : 425.2;
        r.centred(k, mid, r.y + bandH + 12.7, { ...label, spacing: 1.05 });
        lines.forEach((line, n) => r.centred(line, mid, r.y + bandH + 25.5 + n * 11, { font: f.semi, size: 8.25, color: INK }));
      });
    }
    r.y += bandH + cellH + 12;
  }

  // Key facts -----------------------------------------------------------------------------------------------------------
  const status = input.supersededAt ? "Signed Original" : lastAmendment ? "Signed, Amended" : isSigned ? "Signed" : input.status === "draft" ? "Draft" : input.status === "voided" ? "Cancelled" : "Not Signed Yet";
  [["REFERENCE", input.referenceCode], ["EFFECTIVE DATE", formatLongDate(input.effectiveDate)], ["TERM", input.durationLabel], ["STATUS", status]].forEach(([k, v], i) => {
    const x = 43.1 + i * 129;
    const last = i === 3;
    r.box(x, r.y, 122.3, 37.5, { fill: last ? NAVY : undefined, stroke: EDGE });
    r.text(k, x + 7.7, r.y + 12.3, { font: f.regular, size: 5.625, color: last ? WHITE : MUTED, spacing: 0.825 });
    r.text(v, x + 7.7, r.y + 26.4, { font: f.title, size: fitSize(v, f.title, 9.75, 6, 107), color: last ? WHITE : NAVY });
  });
  r.y += 37.9;

  if (input.supersededAt || lastAmendment) {
    r.y += 11;
    if (input.supersededAt) r.notice("Signed original.", `This is the text as it was signed on ${formatIndianDate(input.signedAt)}. An amended text replaced it on ${formatIndianDate(input.supersededAt)}. This original is kept unchanged as a record.`);
    else r.notice(`Amended on ${formatIndianDate(lastAmendment?.amendedAt)}.`, `The agreement was signed on ${formatIndianDate(input.signedAt)} with an earlier text. The amendment record at the end lists every change, and the signed original is kept with its own seal.`);
  }

  // Clauses -------------------------------------------------------------------------------------------------------------
  for (const section of input.sections) {
    const layouts = section.clauses.map((clause) => r.layoutClause(clause));
    // A heading never stands alone at the bottom of a page: its first clause follows below it.
    r.heading(section.heading, layouts[0]?.height ?? 0);
    layouts.forEach((layout) => r.clause(layout));
  }

  // Signatures ----------------------------------------------------------------------------------------------------------
  const signer = isSigned ? input.signedName || input.recipientName : input.recipientName;
  const declaration = lastAmendment
    ? `On ${formatIndianDate(input.signedAt)} the signatory confirmed having read the agreement as it then stood, being authorised to sign it, and agreeing to be legally bound by it under Section 10A of the Information Technology Act, 2000 and the Indian Contract Act, 1872. The changes made after that day are listed in the amendment record.`
    : "By signing, each party confirms that it has read the entire agreement, is authorised to sign it, and agrees to be legally bound by it under Section 10A of the Information Technology Act, 2000 and the Indian Contract Act, 1872.";
  const certificate: [string, string][] = isSigned && input.signedAt
    ? [
        ["Signed by", [signer, shortRole(input.signedRole || input.recipientRole)].filter(Boolean).join(", ")],
        ["Signed in with", input.signedEmail || input.recipientEmail],
        ["Date and time", exactTime(input.signedAt)],
        ...(input.acceptedSections ? [["Acceptance", `All ${input.acceptedSections} sections were accepted one by one before signing`] as [string, string]] : []),
        [lastAmendment ? "Seal of the current text" : "Seal (SHA-256)", input.documentHash ?? ""],
        ["Check the seal at", VERIFY_PAGE],
      ]
    : [];
  const declarationLines = r.rich(emphasise(declaration), 7.5, CW).length;
  r.heading("Signatures", declarationLines * 10.9 + 9 + SIGNATURE_BOX);
  r.paragraph(emphasise(declaration));
  r.y += 9;
  signatureBox(r, 43.1, {
    party: COMMUNITY,
    name: input.cscSignatoryName,
    role: shortRole(input.cscSignatoryRole),
    date: input.issuedAt ? formatIndianDate(input.issuedAt) : "",
    hint: input.issuedAt ? "Issued digitally through CSC Circle" : "Issued when it is sent for signing",
  });
  signatureBox(r, 306.4, {
    party: secondParty,
    name: signer,
    role: shortRole((isSigned && input.signedRole) || input.recipientRole || "Authorised Signatory"),
    date: isSigned ? formatIndianDate(input.signedAt) : "",
    ...(isSigned ? { signature: signer } : { hint: "Not signed yet" }),
  });
  r.y += SIGNATURE_BOX + 2;

  if (certificate.length) {
    r.heading("Certificate of Electronic Signature", certificate.length * 17 + 12);
    const top = r.y;
    r.facts(certificate, qr ? R - 84 : R);
    if (qr) {
      const h = r.y - top;
      const size = Math.min(72, h - 16);
      r.c.rect(R - 84, top, 84, h - 0.75, { fill: WHITE });
      r.c.image(qr, R - 4 - size, top + (h - size) / 2, size, size);
    }
  } else {
    r.y += 5;
    r.paragraph([{ text: "The certificate of the electronic signature and the SHA-256 seal are added here when the second party signs.", strong: false }], 7.125, 10.3, GREY);
  }

  // Changes after signing -------------------------------------------------------------------------------------------------
  for (const amendment of amendments) {
    r.heading(amendments.length > 1 ? `Amendment Record ${amendment.number}` : "Amendment Record", 110);
    r.facts([
      ["Amended on", formatIndianDate(amendment.amendedAt)],
      ["Signed text", `The signature of ${formatIndianDate(input.signedAt)} was given to the earlier text, which is kept unchanged`],
      [amendment.number === 1 ? "Seal of the signed original" : "Seal of the earlier text", amendment.replacedHash ?? ""],
      ["Second party", `Agreement to the changes confirmed to CSC by ${amendment.confirmedBy}`],
    ]);
    r.y += 4;
    r.paragraph([{ text: "Every seal belongs to one exact text. The amended text therefore has its own seal in the certificate above, which differs from this one. Both can be checked on the verification page.", strong: false }], 7.125, 10.3, GREY);
    r.y += 5;
    r.ensure(36);
    r.text("WHAT CHANGED", 52.5, r.y + 9.6, { font: f.bold, size: 5.625, color: MUTED, spacing: 0.825 });
    r.y += 13;
    amendment.changes.forEach((change, index) => {
      const lines = r.rich(emphasise(change, names), 7.5, TEXT_RIGHT - 66);
      r.ensure(lines.length * 10.9 + 3);
      if (r.y === TOP) r.y += 8.5;
      r.text(`${index + 1}.`, 52.5, r.y + 8.4, { font: f.bold, size: 7.5, color: NAVY });
      lines.forEach((line, i) => r.drawLine(line, 66, r.y + 8.4 + i * 10.9, 7.5));
      r.y += lines.length * 10.9 + 3;
    });
  }

  r.footers(input.referenceCode);
  doc.setTitle(`${input.title} ${input.referenceCode}`);
  doc.setAuthor(COMMUNITY);
  doc.setSubject(`${input.subtitle} (${status}, ${fullDate(new Date())})`);
  return Buffer.from(await doc.save());
}
