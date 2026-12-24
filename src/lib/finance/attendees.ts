/** The people behind a payment, for the financial report with receipts. One entry per ticket, the person who paid first. */

export interface Attendee {
  name: string;
  email: string | null;
  phone: string | null;
  organization: string | null;
}

export interface BookingPeople {
  full_name: string | null;
  email: string | null;
  whatsapp: string | null;
  organization: string | null;
  attendee_count: number;
  additional_attendee_names: string | null;
  /** The booking form adds one line here for every extra attendee, with that person's own details. */
  dietary_accessibility_notes: string | null;
}

const DETAILS = /^\[Attendee \d+\] (.+?) \| (\S+@\S+) \| (\+?[\d\s()-]{8,21}) \| (.+) \| [^|]+$/;
const NOT_AN_ORGANIZATION = /^(n\.?\/?a\.?|nil|none|no|not applicable|[-.]+)$/i;

/** Names typed only in small letters or only in capitals are printed as names. Initials stay as they are. */
export function tidyName(raw: string): string {
  const name = raw.replace(/\s+/g, " ").trim();
  if (name === name.toLowerCase()) return name.replace(/(^|[\s.'-])(\p{L})/gu, (_, before: string, letter: string) => before + letter.toUpperCase());
  if (name === name.toUpperCase()) return name.replace(/\p{L}{3,}/gu, (word) => word[0] + word.slice(1).toLowerCase());
  return name;
}

/** Some people type their email address or "NA" as the organisation. That is not a name to print. */
function tidyOrganization(raw: string | null): string | null {
  const value = (raw ?? "").replace(/\s+/g, " ").trim();
  return !value || value.includes("@") || NOT_AN_ORGANIZATION.test(value) ? null : value;
}

function person(name: string | null, email: string | null, phone: string | null, organization: string | null): Attendee {
  return { name: tidyName(name ?? "") || "Name not given", email: email?.trim() || null, phone: phone?.trim() || null, organization: tidyOrganization(organization) };
}

const sameName = (a: string, b: string) => a.replace(/\s+/g, " ").trim().toLowerCase() === b.replace(/\s+/g, " ").trim().toLowerCase();

function typedNames(raw: string | null, wanted: number): string[] {
  const split = (pattern: RegExp) => (raw ?? "").split(pattern).map((n) => n.trim()).filter(Boolean);
  const lines = split(/[\r\n;]+/);
  return lines.length < wanted ? split(/[\r\n;,]+/) : lines;
}

/** Every person on a booking, always exactly as many as there are tickets. */
export function listAttendees(booking: BookingPeople): Attendee[] {
  const extra = Math.max(0, Math.trunc(Number(booking.attendee_count) || 1) - 1);
  const details = (booking.dietary_accessibility_notes ?? "").split(/\r?\n/).flatMap((line) => {
    const match = DETAILS.exec(line.trim());
    return match ? [person(match[1], match[2], match[3], match[4])] : [];
  });
  const names = typedNames(booking.additional_attendee_names, extra);
  const others = Array.from({ length: extra }, (_, i) => {
    // The last ticket keeps any names that are left over, so nobody disappears from the report.
    const name = i === extra - 1 && names.length > extra ? names.slice(i).join(", ") : names[i];
    if (!name) return details[i] ?? person(null, null, null, null);
    return details.find((d) => sameName(d.name, name)) ?? person(name, null, null, null);
  });
  return [person(booking.full_name, booking.email, booking.whatsapp, booking.organization), ...others];
}

const GROUP_HEADING = "Group Attendees:";

/**
 * How the booking forms store a group: the names for the tickets, and below the note one line for every other person with
 * their own details. listAttendees reads the lines back for the reports and the lists.
 */
export function groupDetails(
  others: { fullName: string; email: string; whatsapp: string; organization: string; role: string }[] | undefined,
  note: string | undefined,
): { names?: string; notes?: string } {
  const own = note?.trim() ?? "";
  if (!others?.length) return { notes: own || undefined };
  const tidy = (value: string) => value.replace(/\s+/g, " ").trim();
  const lines = others.map((p, i) => `[Attendee ${i + 2}] ${[p.fullName, p.email, p.whatsapp, p.organization, p.role].map(tidy).join(" | ")}`);
  return { names: others.map((p) => tidy(p.fullName)).join("\n"), notes: [own, [GROUP_HEADING, ...lines].join("\n")].filter(Boolean).join("\n\n") };
}

/** What the person really wrote as a note, without the lines the form adds for the other attendees. */
export function notesWithoutPeople(notes: string | null): string {
  return (notes ?? "").split(/\r?\n/).filter((line) => !DETAILS.test(line.trim()) && line.trim() !== GROUP_HEADING).join("\n").trim();
}

/** The price of each ticket in a payment. The parts always add up to the amount paid. */
export function ticketAmounts(amountPaise: number, tickets: number): number[] {
  const each = Math.floor(amountPaise / tickets);
  return Array.from({ length: tickets }, (_, i) => (i === 0 ? amountPaise - each * (tickets - 1) : each));
}
