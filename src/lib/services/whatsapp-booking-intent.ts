/**
 * Natural-language booking helpers for the WhatsApp agent. Pure functions (no I/O) so they are
 * easy to test. The agent speaks English and Tanglish only.
 */

// An action verb that means "I want a place": book, register, reserve, sign up, enrol, buy ticket, join.
const ACTION =
  /\b(book|booking|register|registration|reserve|reservation|sign\s?up|enrol+|enroll|buy|purchase|get)\b[^.?!]{0,40}\b(ticket|tickets|seat|seats|spot|slot|place|event|meet|meetup|networking|me|us|myself|pass)\b|\b(register|book|reserve|enrol+|enroll|sign\s?up)\b|\b(register|book|ticket|seat)\s+(panna|pannanum|pannunga|pannu|venum|vena)\b|\b(ticket|seat|pass)\s+venum\b|\bjoin\s+panna(num)?\b|\bvara(nu|num)m?\b[^.?!]{0,20}\bevent\b/i;

// Pure information questions are not bookings: "what is the ticket price", "is food included".
const INFO_ONLY = /^(what|when|where|who|which|how much|how many|is|are|does|do|can i know|tell me)\b(?!.*\b(book|register|reserve|sign\s?up|enrol+)\b)/i;

const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/;

/** True when the message asks to book or register (not just asks about the event). */
export function detectBookingIntent(text: string): boolean {
  const t = (text || "").trim();
  if (t.length < 3 || t.length > 300) return false;
  if (INFO_ONLY.test(t)) return false;
  return ACTION.test(t);
}

/** True when the message points at the women's networking event (or says nothing specific). */
export function mentionsFeaturedEvent(text: string): boolean {
  return /\b(women|woman|ladies|rotaract|she\s?builds|networking|texcity|entrepreneurs?)\b/i.test(text || "");
}

export type GuestDetails = { name: string; email: string };

/**
 * Parses "Priya Sharma, priya@example.com" (any order, comma or space separated) from the text that follows CONFIRM.
 * Returns null unless both a plausible name and a valid email are present.
 */
export function parseGuestDetails(rest: string): GuestDetails | null {
  const text = (rest || "").trim();
  const emailMatch = text.match(EMAIL);
  if (!emailMatch) return null;
  const email = emailMatch[0].toLowerCase();
  const name = text
    .replace(emailMatch[0], " ")
    .replace(/\b(name|email|mail|is|my)\b\s*[:\-]?/gi, " ")
    .replace(/[,;|]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (name.length < 2 || name.length > 80 || /\d/.test(name) || !/[A-Za-z]/.test(name)) return null;
  return { name, email };
}
