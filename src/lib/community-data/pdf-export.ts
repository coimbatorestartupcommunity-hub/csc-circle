import "server-only";

import fontkit from "@pdf-lib/fontkit";
import { PDFDocument, PDFName, PDFString, type Color, type PDFFont } from "pdf-lib";
import { memberCategories, normalizeWebsiteUrl, type CommunityDataFilter, type MemberCategory } from "@/lib/community-data/schema";
import type { CommunityMember } from "@/lib/community-data/service";
import { tidyName } from "@/lib/finance/attendees";
import { canPrint, fit, fullDate, hex, NOT_A_LETTER, widthOf, wrap } from "@/lib/finance/pdf-kit";
import {
  BAND, BOTTOM, BOX, BrandedDocument, CW, EDGE, H, INK, L, loadDocumentFonts, loadLogo, MUTED, NAVY, R, ROW_LINE, W, WHITE,
  type DocumentFonts, type Logo, type Style,
} from "@/lib/pdf/branded-document";
import { displayPhone } from "@/lib/phone/key";

/**
 * The answers of the member survey as a report: a summary with the most common answers, a list of all members with the
 * page of their details, and one card per member. Every card has the same parts in the same places. Members are grouped
 * by category, and each category has its own colour.
 */

const CATEGORY: Record<MemberCategory, { plural: string; color: Color; tint: Color }> = {
  "Startup Founder": { plural: "Startup Founders", color: hex("#5046c9"), tint: hex("#eeedfb") },
  "Idea Stage": { plural: "Idea Stage", color: hex("#c76a12"), tint: hex("#fdf1e3") },
  "Established Business": { plural: "Established Businesses", color: hex("#0b8f80"), tint: hex("#e4f5f2") },
};
const ORDER: MemberCategory[] = ["Startup Founder", "Idea Stage", "Established Business"];
const BAR = hex("#2f5d9e");
const BAR_MUTED = hex("#b9c2d0");
const LINK = hex("#1d4ed8");
const ON_NAVY = hex("#c8d3ea");
const NOT_GIVEN = "Not given";

/** Where the content starts on every page after the first. */
const PAGE_TOP = 74;

const list = (value: readonly string[] | null | undefined, other: string | null | undefined): string[] =>
  (value ?? []).map((item) => (item === "Other" && other?.trim() ? `Other: ${other.trim()}` : item));
const single = (value: string | null | undefined, other?: string | null): string =>
  value === "Other" && other?.trim() ? `Other: ${other.trim()}` : value?.trim() ?? "";

function dateAndTime(iso: string): string {
  const time = new Date(iso).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", hour12: true, timeZone: "Asia/Kolkata" });
  return `${fullDate(iso)}, ${time.replace(/\u202f/g, " ")}`;
}

/** "COIMBATORE", "coimbatore" and "Coimbatore - Tamil Nadu" count as one city in the summary. */
function cityName(value: string): string {
  return tidyName(value.split(/\s+-\s+|[,/]/)[0].trim().toLowerCase());
}

// ---------------------------------------------------------------------------------------------------------------------
// Text that people typed themselves
// ---------------------------------------------------------------------------------------------------------------------

/** Emojis are left out. Anything else that no font can draw is reported as lost. */
function printable(raw: string, font: PDFFont): { text: string; lost: boolean } {
  let lost = 0;
  let text = "";
  for (const letter of raw.normalize("NFC").replace(/\r\n?/g, "\n").replace(/\t|\p{Zs}/gu, " ")) {
    if (letter === "\n" || canPrint(letter, font)) text += letter;
    else if (!NOT_A_LETTER.test(letter)) {
      lost += 1;
      text += "?";
    }
  }
  const paragraphs = text.split(/\s*\n\s*/).map((part) => part.replace(/ {2,}/g, " ").replace(/ ([,.;:!?])/g, "$1").trim()).filter(Boolean);
  // An answer in a script this report has no font for would only be a row of question marks.
  if (lost > 5 && lost > raw.length * 0.3) return { text: "Written in letters that cannot be printed here. The CSV file has the full text.", lost: true };
  return { text: paragraphs.join(paragraphs.length > 10 ? " " : "\n"), lost: lost > 0 };
}

// ---------------------------------------------------------------------------------------------------------------------
// One member
// ---------------------------------------------------------------------------------------------------------------------

interface Card {
  number: number;
  category: MemberCategory;
  name: string;
  business: string;
  industry: string;
  city: string;
  facts: [label: string, value: string, url?: string][];
  texts: [label: string, text: string][];
  chips: [label: string, items: string[]][];
  links: [label: string, url: string][];
  unanswered: string[];
  submitted: string;
  /** Other entries with the same email address or phone number. */
  same: number[];
  lost: boolean;
}

const LABELS: Record<MemberCategory, { about: string; team: string; more: string; wish: string }> = {
  "Startup Founder": { about: "About the startup", team: "Team", more: "Current focus", wish: "Help for the startup" },
  "Idea Stage": { about: "About the idea", team: "Looking for a co-founder", more: "Problem to solve", wish: "Help for the idea" },
  "Established Business": { about: "About the business", team: "Since, team size", more: "", wish: "Wants to connect with" },
};

function toCard(row: CommunityMember, number: number, read: (value: string) => { text: string; lost: boolean }): Card {
  let lost = false;
  const t = (value: string | null | undefined): string => {
    const result = read(value ?? "");
    lost ||= result.lost;
    return result.text;
  };
  const line = (value: string | null | undefined) => t(value).replace(/\n/g, " ");
  const category = memberCategories.includes(row.member_category as MemberCategory) ? (row.member_category as MemberCategory) : "Idea Stage";
  const labels = LABELS[category];
  const team = category === "Startup Founder" ? row.startup_team_structure
    : category === "Idea Stage" ? row.seeking_cofounder
      : [row.established_year ? `Since ${row.established_year}` : "", row.business_team_size ?? ""].filter(Boolean).join(", ");
  const more = category === "Startup Founder" ? row.startup_current_focus : category === "Idea Stage" ? row.idea_problem_statement : null;
  const wish = category === "Startup Founder" ? list(row.startup_support, row.startup_support_other)
    : category === "Idea Stage" ? list(row.idea_support, row.idea_support_other)
      : list(row.business_connections, row.business_connections_other);

  const phone = displayPhone(row.contact_number) || line(row.contact_number);
  const texts: [string, string][] = [[labels.about, t(row.description)], ...(labels.more ? [[labels.more, t(more)] as [string, string]] : []), ["Biggest challenge", t(row.biggest_challenge)]];
  const chips: [string, string[]][] = [["Support needed", list(row.support_needed, row.support_needed_other).map(line)], [labels.wish, wish.map(line)]];
  const links: [string, string][] = [["Website", line(row.website_url)], ["LinkedIn", line(row.linkedin_url)], ["Portfolio", line(row.portfolio_url)]];
  const empty = [...texts.filter(([, value]) => !value), ...chips.filter(([, items]) => !items.length), ...links.filter(([, url]) => !url)].map(([label]) => label);

  const submitted = dateAndTime(row.created_at);
  const consent = row.consent_at ? dateAndTime(row.consent_at) : "";
  return {
    number,
    category,
    name: tidyName(line(row.full_name)) || "Name not given",
    business: line(row.business_or_idea_name),
    industry: line(single(row.industry_sector, row.industry_other)),
    city: tidyName(line(row.city)),
    facts: [
      ["Phone", phone, `tel:+${phone.replace(/\D/g, "")}`],
      ["Email", line(row.email), `mailto:${row.email.trim()}`],
      ["City", tidyName(line(row.city))],
      ["Preferred contact", line(row.preferred_contact_method)],
      ["Industry", line(single(row.industry_sector, row.industry_other))],
      ["Current stage", line(row.current_stage)],
      [labels.team, line(team)],
      ["Found CSC through", line(single(row.discovery_source, row.discovery_source_other))],
    ],
    texts: texts.filter(([, value]) => value),
    chips: chips.filter(([, items]) => items.length),
    links: links.filter(([, url]) => url),
    unanswered: empty,
    submitted: `Submitted on ${submitted}.${consent && consent !== submitted ? ` Privacy consent recorded on ${consent}.` : consent ? " Privacy consent recorded with the form." : ""}`,
    same: [],
    lost,
  };
}

/** Some people answer the survey again. Their entries point to each other, so nobody is taken for two members. */
function connectRepeated(cards: { card: Card; row: CommunityMember }[]): number {
  const seen = new Map<string, Card[]>();
  for (const { card, row } of cards) {
    const key = row.email.trim().toLowerCase();
    seen.set(key, [...(seen.get(key) ?? []), card]);
  }
  for (const group of seen.values()) for (const card of group) card.same = group.filter((other) => other !== card).map((other) => other.number);
  return seen.size;
}

// ---------------------------------------------------------------------------------------------------------------------
// The document
// ---------------------------------------------------------------------------------------------------------------------

const PAD = 14;
const X = L + 3 + PAD;
const RIGHT = R - PAD;
/** The four columns of the facts. The first one is also the column of the labels below them. */
const COLUMNS = [X, X + 108, X + 262, X + 364];
const VALUE_X = COLUMNS[1];
const LINE = 10.9;

interface Block {
  height: number;
  draw: (top: number) => void;
}

class MemberReport extends BrandedDocument {
  constructor(doc: PDFDocument, f: DocumentFonts, logo: Logo, lit: Logo) {
    super(doc, f, [logo], lit);
  }

  /** The first page has the large title, every other page a slim line with the name of its section. */
  override newPage(section = "") {
    const isFirst = this.pages.length === 0;
    this.startPage();
    if (isFirst) {
      this.c.rect(0, 0, W, 118, { fill: NAVY });
      let x = 0;
      for (const key of ORDER) {
        this.c.rect(x, 118, W / 3, 3, { fill: CATEGORY[key].color });
        x += W / 3;
      }
      this.logo(this.partnerLogos[0], L, 34, 52);
      this.text("COIMBATORE STARTUP COMMUNITY", 109, 48, { font: this.f.brandSemi, size: 7, color: ON_NAVY, spacing: 1.4 });
      this.text("Community Member Report", 109, 70, { font: this.f.title, size: 19.5, color: WHITE });
      this.text("Answers from the CSC Circle member survey", 109, 85.5, { font: this.f.regular, size: 8.25, color: ON_NAVY });
      this.right("PREPARED ON", R, 48, { font: this.f.semi, size: 5.625, color: ON_NAVY, spacing: 0.9 });
      this.right(fullDate(new Date()), R, 61, { font: this.f.semi, size: 8.25, color: WHITE });
      this.y = 137;
      return;
    }
    this.logo(this.partnerLogos[0], L, 31, 24);
    this.text("Community Member Report", 75, 46, { font: this.f.title, size: 8.625, color: NAVY });
    this.right(section, R, 46, { font: this.f.regular, size: 7.125, color: MUTED });
    this.c.rect(L, 61, CW, 0.75, { fill: EDGE });
    this.y = PAGE_TOP;
  }

  /** One line where possible, slightly smaller when that is enough, otherwise several lines. Nothing is cut off. */
  lines(text: string, font: PDFFont, size: number, max: number): { size: number; lines: string[] } {
    let fitted = size;
    while (fitted > size - 1 && widthOf(text, font, fitted) > max) fitted -= 0.125;
    if (widthOf(text, font, fitted) <= max) return { size: fitted, lines: [text] };
    return { size, lines: wrap(text, font, size, max) };
  }

  /** Makes an area of the page clickable: a web address, or another place in this document. */
  link(x: number, y: number, w: number, h: number, target: { url: string } | { page: number; y: number }) {
    const { context } = this.doc;
    const to = "url" in target
      ? { A: { Type: "Action", S: "URI", URI: PDFString.of(target.url.replace(/[^\x21-\x7e]/g, encodeURIComponent)) } }
      : { Dest: [this.pages[target.page].page.ref, PDFName.of("XYZ"), null, H - target.y, null] };
    this.c.page.node.addAnnot(context.register(context.obj({ Type: "Annot", Subtype: "Link", Rect: [x, H - y - h, x + w, H - y], Border: [0, 0, 0], ...to })));
  }

  categoryChip(category: MemberCategory, right: number, y: number) {
    const style: Style = { font: this.f.semi, size: 6.75, color: INK };
    const w = widthOf(category, style.font, style.size) + 21;
    this.box(right - w, y, w, 15, { fill: CATEGORY[category].tint, radius: 7.5 });
    this.c.page.drawCircle({ x: right - w + 9.5, y: H - y - 7.5, size: 2.6, color: CATEGORY[category].color });
    this.text(category, right - w + 15, y + 9.9, style);
    return w;
  }

  /** A row with its label on the left and its content on the right, as in every part of a card. */
  private row(label: string, height: number, content: (top: number) => void): Block {
    return {
      height: height + 11,
      draw: (top) => {
        this.c.rect(X, top, RIGHT - X, 0.6, { fill: ROW_LINE });
        this.text(label, X, top + 13.6, { font: this.f.semi, size: 7.125, color: NAVY });
        content(top + 5.5);
      },
    };
  }

  /** Works out one card: how high it is, and how to draw it. */
  card(m: Card): Block {
    const { f } = this;
    const blocks: Block[] = [];
    const chipWidth = widthOf(m.category, f.semi, 6.75) + 21;
    const names = wrap(m.name, f.title, 11.25, RIGHT - X - 24 - chipWidth - 12);
    const business = wrap(m.business, f.semi, 8.25, RIGHT - X - 24 - chipWidth - 12);
    blocks.push({
      height: 17 + names.length * 13.5 + business.length * 11.2,
      draw: (top) => {
        this.text(String(m.number), X, top + 21.5, { font: f.title, size: 9, color: MUTED });
        names.forEach((line, i) => this.text(line, X + 24, top + 21.5 + i * 13.5, { font: f.title, size: 11.25, color: NAVY }));
        business.forEach((line, i) => this.text(line, X + 24, top + 22.5 + names.length * 13.5 + i * 11.2 - 1, { font: f.semi, size: 8.25, color: INK }));
        this.categoryChip(m.category, RIGHT, top + 11);
      },
    });

    for (const facts of [m.facts.slice(0, 4), m.facts.slice(4)]) {
      const cells = facts.map(([label, value, url], i) => ({ label, url, given: Boolean(value), x: COLUMNS[i], ...this.lines(value || NOT_GIVEN, f.regular, 7.5, (COLUMNS[i + 1] ?? RIGHT + 8) - COLUMNS[i] - 8) }));
      blocks.push({
        height: 17.5 + Math.max(...cells.map((c) => c.lines.length)) * 9.6,
        draw: (top) => {
          this.c.rect(L + 3, top, CW - 3, 17.5 + Math.max(...cells.map((c) => c.lines.length)) * 9.6, { fill: BOX });
          this.c.rect(L + 3, top, CW - 3, 0.6, { fill: ROW_LINE });
          for (const c of cells) {
            this.text(c.label.toUpperCase(), c.x, top + 10.6, { font: f.semi, size: 5.25, color: MUTED, spacing: 0.6 });
            c.lines.forEach((line, i) => this.text(line, c.x, top + 20.6 + i * 9.6, { font: f.regular, size: c.size, color: c.given ? INK : MUTED, slant: !c.given }));
            if (c.given && c.url) this.link(c.x, top + 13, widthOf(c.lines[0], f.regular, c.size), c.lines.length * 9.6 + 1, { url: c.url });
          }
        },
      });
    }

    for (const [label, text] of m.texts) {
      const lines = wrap(text, f.regular, 7.875, RIGHT - VALUE_X);
      blocks.push(this.row(label, lines.length * LINE, (top) => lines.forEach((line, i) => this.text(line, VALUE_X, top + 8.2 + i * LINE, { font: f.regular, size: 7.875, color: INK }))));
    }

    for (const [label, items] of m.chips) {
      const style: Style = { font: f.regular, size: 7.125, color: INK };
      const placed: { text: string; x: number; line: number; w: number }[] = [];
      let x = VALUE_X;
      let line = 0;
      for (const item of items) {
        const text = widthOf(item, style.font, style.size) > RIGHT - VALUE_X - 14 ? fit(item, style.font, style.size, RIGHT - VALUE_X - 14) : item;
        const w = widthOf(text, style.font, style.size) + 14;
        if (x > VALUE_X && x + w > RIGHT) {
          x = VALUE_X;
          line += 1;
        }
        placed.push({ text, x, line, w });
        x += w + 4;
      }
      blocks.push(this.row(label, (line + 1) * 17 - 4, (top) => {
        for (const chip of placed) {
          this.box(chip.x, top - 0.4 + chip.line * 17, chip.w, 13.6, { fill: BAND, radius: 6.8 });
          this.text(chip.text, chip.x + 7, top + 8.9 + chip.line * 17, style);
        }
      }));
    }

    if (m.links.length) {
      blocks.push(this.row("Links", m.links.length * LINE, (top) => m.links.forEach(([label, url], i) => {
        const y = top + 8.2 + i * LINE;
        const shown = fit(url.replace(/^https?:\/\/(www\.)?/i, "").replace(/\/$/, ""), f.regular, 7.5, RIGHT - VALUE_X - 48);
        this.text(label, VALUE_X, y, { font: f.regular, size: 7.5, color: MUTED });
        this.text(shown, VALUE_X + 48, y, { font: f.regular, size: 7.5, color: LINK });
        const target = normalizeWebsiteUrl(url);
        if (target && /^https?:\/\//.test(target)) this.link(VALUE_X + 48, y - 7, widthOf(shown, f.regular, 7.5), 9, { url: target });
      })));
    }

    if (m.unanswered.length) {
      const sentence = m.unanswered.map((label, i) => (i === 0 || label === "LinkedIn" ? label : label[0].toLowerCase() + label.slice(1))).join(", ");
      const lines = wrap(sentence, f.regular, 7.125, RIGHT - VALUE_X);
      blocks.push(this.row("Not answered", lines.length * 9.8, (top) => lines.forEach((line, i) => this.text(line, VALUE_X, top + 8.1 + i * 9.8, { font: f.regular, size: 7.125, color: MUTED }))));
    }
    const note = [
      m.submitted,
      m.same.length ? `The same email address was also used for No. ${m.same.join(" and No. ")}.` : "",
      m.lost ? "Some letters of this entry cannot be printed here; the CSV file has the full text." : "",
    ].filter(Boolean).join(" ");
    const notes = wrap(note, f.regular, 6.375, RIGHT - X);
    blocks.push({
      height: 8 + notes.length * 8.6,
      draw: (top) => {
        this.c.rect(X, top, RIGHT - X, 0.6, { fill: ROW_LINE });
        notes.forEach((line, i) => this.text(line, X, top + 10.4 + i * 8.6, { font: f.regular, size: 6.375, color: MUTED }));
      },
    });

    const height = blocks.reduce((sum, block) => sum + block.height, 0) + 3;
    return {
      height,
      draw: (top) => {
        let y = top;
        for (const block of blocks) {
          block.draw(y);
          y += block.height;
        }
        this.c.rect(L, top, CW, height, { stroke: EDGE, strokeWidth: 0.75 });
        this.c.rect(L, top, 3, height, { fill: CATEGORY[m.category].color });
      },
    };
  }

  /** The name of a category with the number of its entries. */
  groupTitle(category: MemberCategory, count: number, y: number) {
    this.c.rect(L, y + 3, 8, 8, { fill: CATEGORY[category].color });
    this.text(CATEGORY[category].plural, L + 15, y + 11, { font: this.f.title, size: 11.25, color: NAVY });
    this.text(`${count} ${count === 1 ? "entry" : "entries"}`, L + 21 + widthOf(CATEGORY[category].plural, this.f.title, 11.25), y + 11, { font: this.f.regular, size: 7.875, color: MUTED });
  }

  /** The most common answers to one question. The longest bar is the most common answer. */
  bars(title: string, note: string, answers: Map<string, number>, x: number, y: number, rows: number) {
    const w = 246;
    const sorted = [...answers].filter(([label]) => label !== NOT_GIVEN).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
    const missing = answers.get(NOT_GIVEN) ?? 0;
    const room = rows - (missing ? 1 : 0);
    const shown = sorted.length > room ? sorted.slice(0, room - 1) : sorted;
    const rest = sorted.slice(shown.length);
    const entries: { label: string; count: number; muted?: boolean }[] = [
      ...shown.map(([label, count]) => ({ label, count })),
      ...(rest.length ? [{ label: `${rest.length} more answers`, count: rest.reduce((sum, [, count]) => sum + count, 0), muted: true }] : []),
      ...(missing ? [{ label: NOT_GIVEN, count: missing, muted: true }] : []),
    ];
    const most = Math.max(1, ...entries.map((entry) => entry.count));
    this.text(title, x, y + 8, { font: this.f.semi, size: 8.25, color: NAVY });
    if (note) this.right(note, x + w, y + 8, { font: this.f.regular, size: 6.375, color: MUTED });
    this.c.rect(x, y + 13, w, 0.75, { fill: EDGE });
    const barX = x + 128;
    this.c.rect(barX - 0.75, y + 18, 0.75, entries.length * 13.4, { fill: hex("#cfd5e1") });
    entries.forEach((entry, i) => {
      const top = y + 18 + i * 13.4;
      const name = this.lines(entry.label, this.f.regular, 7.125, 122);
      this.text(name.lines.length > 1 ? fit(entry.label, this.f.regular, 7.125, 122) : entry.label, x, top + 9.2, { font: this.f.regular, size: name.size, color: entry.muted ? MUTED : INK });
      const length = Math.max(3, (entry.count / most) * 98);
      this.c.page.drawSvgPath(`M 0 0 H ${length - 2.5} Q ${length} 0 ${length} 2.5 V 5 Q ${length} 7.5 ${length - 2.5} 7.5 H 0 Z`, { x: barX, y: H - top - 3, color: entry.muted ? BAR_MUTED : BAR });
      this.text(String(entry.count), barX + length + 5, top + 9.2, { font: this.f.semi, size: 7.125, color: INK });
    });
  }
}

/** Shares in whole percent that always add up to 100. */
export function wholePercents(counts: number[]): number[] {
  const total = counts.reduce((sum, n) => sum + n, 0);
  if (!total) return counts.map(() => 0);
  const exact = counts.map((n) => (n / total) * 100);
  const result = exact.map(Math.floor);
  const order = exact.map((value, i) => ({ i, rest: value - result[i] })).sort((a, b) => b.rest - a.rest);
  for (let left = 100 - result.reduce((sum, n) => sum + n, 0), k = 0; left > 0; left--, k++) result[order[k].i] += 1;
  return result;
}

function count(values: (string | null | undefined)[]): Map<string, number> {
  const answers = new Map<string, number>();
  for (const value of values) answers.set(value || NOT_GIVEN, (answers.get(value || NOT_GIVEN) ?? 0) + 1);
  return answers;
}

const SORT_LABEL: Record<CommunityDataFilter["sort"], string> = { newest: "Newest first", oldest: "Oldest first", name_asc: "Name, A to Z", name_desc: "Name, Z to A" };

/** Puts blocks on pages: never split, never past the bottom. */
function flow(blocks: { height: number; keep?: number }[], start: number, top: number): { page: number; y: number }[] {
  let page = 0;
  let y = start;
  return blocks.map(({ height, keep = 0 }) => {
    if (y > top && y + height + keep > BOTTOM) {
      page += 1;
      y = top;
    }
    const place = { page, y };
    y += height;
    return place;
  });
}

export async function createCommunityDataPdf(rows: CommunityMember[], filter: CommunityDataFilter, total: number): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  const f = await loadDocumentFonts(doc, [rows, filter], true);
  const read = (value: string) => printable(value, f.regular);

  const [logo, lit] = await Promise.all([loadLogo(doc, "Coimbatore Startup Community", "builtin:csc"), loadLogo(doc, "Logic Intelligence Technologies", "builtin:lit")]);
  const r = new MemberReport(doc, f, logo, lit);

  const groups = ORDER.map((category) => ({ category, rows: rows.filter((row) => row.member_category === category) }));
  let number = 0;
  const entries = groups.flatMap((group) => group.rows.map((row) => ({ row, card: toCard(row, ++number, read) })));
  const people = connectRepeated(entries);
  const members = ORDER.map((category) => ({ category, cards: entries.filter(({ card }) => card.category === category).map(({ card }) => card) })).filter((group) => group.cards.length);

  // Key figures ---------------------------------------------------------------------------------------------------------
  const shares = wholePercents(groups.map((group) => group.rows.length));
  const tile = (i: number) => L + i * 130;
  r.box(tile(0) + 0.4, r.y, 119.6, 48, { fill: NAVY });
  r.text("ENTRIES IN THIS REPORT", tile(0) + 11, r.y + 15, { font: f.semi, size: 5.625, color: ON_NAVY, spacing: 0.6 });
  r.text(String(rows.length), tile(0) + 11, r.y + 36.5, { font: f.title, size: 18, color: WHITE });
  groups.forEach((group, i) => {
    const x = tile(i + 1);
    r.c.rect(x, r.y, 120, 48, { stroke: EDGE, strokeWidth: 0.75 });
    r.c.rect(x, r.y, 3, 48, { fill: CATEGORY[group.category].color });
    r.text(CATEGORY[group.category].plural.toUpperCase(), x + 12, r.y + 15, { font: f.semi, size: 5.625, color: MUTED, spacing: 0.6 });
    r.text(String(group.rows.length), x + 12, r.y + 36.5, { font: f.title, size: 18, color: NAVY });
    r.right(`${shares[i]}%`, x + 111, r.y + 36.5, { font: f.regular, size: 7.875, color: MUTED });
  });
  r.y += 60;

  // What the report contains --------------------------------------------------------------------------------------------
  const dates = rows.map((row) => row.created_at).sort((a, b) => Date.parse(a) - Date.parse(b));
  const day = (value: string) => fullDate(`${value}T12:00:00+05:30`);
  const conditions = [
    filter.category && `Category: ${filter.category}`,
    filter.search?.trim() && `Search: ${read(filter.search).text}`,
    filter.city?.trim() && `City: ${read(filter.city).text}`,
    filter.industry && `Industry: ${filter.industry}`,
    filter.stage && `Stage: ${filter.stage}`,
    filter.support && `Support: ${filter.support}`,
    (filter.from || filter.to) && `Submitted${filter.from ? ` from ${day(filter.from)}` : ""}${filter.to ? ` until ${day(filter.to)}` : ""}`,
  ].filter(Boolean) as string[];
  const selection: [string, string][] = [
    ["Selection", conditions.join("  ·  ") || "All answers to the survey"],
    ["Received", dates.length ? (fullDate(dates[0]) === fullDate(dates[dates.length - 1]) ? fullDate(dates[0]) : `${fullDate(dates[0])} to ${fullDate(dates[dates.length - 1])}`) : "No answers"],
    ...(people < rows.length ? [["People", `${people} people, because some answered more than once. Their entries refer to each other.`] as [string, string]] : []),
    ["Order", `Grouped by category, then ${SORT_LABEL[filter.sort].charAt(0).toLowerCase()}${SORT_LABEL[filter.sort].slice(1)}`],
  ];
  const selected = selection.map(([label, value]) => ({ label, lines: wrap(value, f.regular, 7.875, CW - 96) }));
  const boxH = 11 + selected.reduce((sum, row) => sum + row.lines.length * 11.4 + 2, 0);
  r.c.rect(L, r.y, CW, boxH, { fill: BAND });
  let y = r.y + 6;
  for (const row of selected) {
    r.text(row.label, L + 12, y + 8.6, { font: f.semi, size: 7.125, color: NAVY });
    row.lines.forEach((line, i) => r.text(line, L + 84, y + 8.6 + i * 11.4, { font: f.regular, size: 7.875, color: INK }));
    y += row.lines.length * 11.4 + 2;
  }
  r.y += boxH + 16;

  if (!rows.length) r.text("No survey answers match this selection.", L, r.y + 12, { font: f.regular, size: 9, color: INK });

  // Most common answers -------------------------------------------------------------------------------------------------
  const isShort = rows.length <= 3;
  if (rows.length && !isShort) {
    const charts: [string, string, Map<string, number>][] = [
      ["Industry", "", count(rows.map((row) => row.industry_sector))],
      ["Support needed", "Several answers possible", count(rows.flatMap((row) => (row.support_needed?.length ? row.support_needed : [null])))],
      ["Current stage", "", count(rows.map((row) => row.current_stage))],
      ["City", "", count(rows.map((row) => (row.city?.trim() ? cityName(read(row.city).text) : null)))],
      ["Found CSC through", "", count(rows.map((row) => row.discovery_source))],
      ["Preferred contact", "", count(rows.map((row) => row.preferred_contact_method))],
    ];
    const pairs = [charts.slice(0, 2), charts.slice(2, 4), charts.slice(4, 6)];
    const heightOf = (pair: typeof charts, most: number) => 18 + Math.min(most, Math.max(...pair.map(([, , answers]) => answers.size))) * 13.4 + 15;
    // As many answers as the page has room for.
    let most = 12;
    while (most > 5 && r.y + pairs.reduce((sum, pair) => sum + heightOf(pair, most), 0) - 15 > BOTTOM) most -= 1;
    for (const pair of pairs) {
      pair.forEach(([title, note, answers], k) => r.bars(title, note, answers, L + k * 264, r.y, most));
      r.y += heightOf(pair, most);
    }
  }

  // Where everything goes -----------------------------------------------------------------------------------------------
  const tableRows = members.flatMap((group) => [
    { kind: "group" as const, category: group.category, count: group.cards.length, height: 21, keep: 20 },
    ...group.cards.map((card) => {
      const cells = [
        wrap(card.name, f.semi, 7.5, 112),
        wrap(card.business, f.regular, 7.5, 132),
        wrap(card.industry || NOT_GIVEN, f.regular, 7.125, 112),
        wrap(card.city || NOT_GIVEN, f.regular, 7.125, 72),
      ];
      return { kind: "member" as const, card, cells, height: Math.max(...cells.map((cell) => cell.length)) * 9.6 + 7.4 };
    }),
  ]);
  const TABLE_TOP = PAGE_TOP + 24 + 15;
  const tablePlaces = isShort ? [] : flow(tableRows, TABLE_TOP, PAGE_TOP + 15);
  const tablePages = tablePlaces.length ? tablePlaces[tablePlaces.length - 1].page + 1 : 0;

  const items = members.flatMap((group) => {
    const cards = group.cards.map((card) => ({ kind: "card" as const, category: group.category, card, block: r.card(card) }));
    return [{ kind: "title" as const, category: group.category, count: cards.length, height: 25, keep: cards[0].block.height }, ...cards.map((c) => ({ ...c, height: c.block.height + 13 }))];
  });
  const places = flow(items.map((item) => ({ ...item, height: item.kind === "card" ? item.height - 13 : item.height })).map((item, i) => ({ height: items[i].height, keep: item.kind === "title" ? item.keep : -13 })), isShort ? r.y : PAGE_TOP, PAGE_TOP);
  const firstDetailPage = isShort ? 0 : 1 + tablePages;
  const pageOf = new Map(items.flatMap((item, i) => (item.kind === "card" ? [[item.card.number, { page: firstDetailPage + places[i].page, y: places[i].y }] as const] : [])));

  // All pages exist before the list is drawn, so that every name can lead to its card.
  const sectionOf = (page: number) => {
    const first = items.find((_, i) => places[i].page === page);
    return first ? CATEGORY[first.category].plural : "";
  };
  for (let page = 1; page <= tablePages; page++) r.newPage("All Members");
  const detailPages = places.length ? places[places.length - 1].page + 1 : 0;
  for (let page = isShort ? 1 : 0; page < detailPages; page++) r.newPage(sectionOf(page));

  // The list of all members ---------------------------------------------------------------------------------------------
  const head: Style = { font: f.bold, size: 5.625, color: MUTED, spacing: 0.7 };
  for (let page = 0; page < tablePages; page++) {
    r.c = r.pages[1 + page];
    let top = PAGE_TOP;
    if (page === 0) {
      r.text("All Members", L, top + 13, { font: f.title, size: 13.5, color: NAVY });
      r.right("Choose a name to open the details", R, top + 13, { font: f.regular, size: 7.125, color: MUTED });
      top += 24;
    }
    r.c.rect(L, top, CW, 15, { fill: NAVY });
    const onDark = { ...head, color: WHITE };
    r.text("NO.", L + 6, top + 9.6, onDark);
    r.text("NAME", 68, top + 9.6, onDark);
    r.text("BUSINESS OR IDEA", 188, top + 9.6, onDark);
    r.text("INDUSTRY", 328, top + 9.6, onDark);
    r.text("CITY", 448, top + 9.6, onDark);
    r.right("PAGE", R - 6, top + 9.6, onDark);
  }
  tableRows.forEach((row, i) => {
    const place = tablePlaces[i];
    if (!place) return;
    r.c = r.pages[1 + place.page];
    if (row.kind === "group") {
      r.c.rect(L, place.y, CW, row.height, { fill: CATEGORY[row.category].tint });
      r.c.rect(L, place.y, 3, row.height, { fill: CATEGORY[row.category].color });
      r.text(CATEGORY[row.category].plural, L + 12, place.y + 13.4, { font: f.bold, size: 7.875, color: INK });
      r.right(`${row.count} ${row.count === 1 ? "entry" : "entries"}`, R - 6, place.y + 13.4, { font: f.regular, size: 7.125, color: INK });
      return;
    }
    const base = place.y + 11.2;
    const target = pageOf.get(row.card.number);
    r.text(String(row.card.number), L + 6, base, { font: f.regular, size: 7.125, color: MUTED });
    [68, 188, 328, 448].forEach((x, k) => row.cells[k].forEach((line, n) => r.text(line, x, base + n * 9.6, { font: k === 0 ? f.semi : f.regular, size: k < 2 ? 7.5 : 7.125, color: line === NOT_GIVEN ? MUTED : INK })));
    if (target) {
      r.right(String(target.page + 1), R - 6, base, { font: f.semi, size: 7.5, color: NAVY });
      r.link(L, place.y, CW, row.height, target);
    }
    r.c.rect(L, place.y + row.height - 0.6, CW, 0.6, { fill: ROW_LINE });
  });

  // One card per member -------------------------------------------------------------------------------------------------
  items.forEach((item, i) => {
    r.c = r.pages[firstDetailPage + places[i].page];
    if (item.kind === "title") r.groupTitle(item.category, item.count, places[i].y);
    else item.block.draw(places[i].y);
  });

  if (total > rows.length) throw new Error("The report does not contain every matching record.");
  r.footers("Private member data · For CSC administrators only");
  doc.setTitle("Community Member Report");
  doc.setAuthor("Coimbatore Startup Community");
  doc.setSubject("Answers from the CSC Circle member survey");
  return doc.save();
}
