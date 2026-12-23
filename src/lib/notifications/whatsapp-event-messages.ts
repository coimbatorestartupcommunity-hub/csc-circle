/**
 * Professional WhatsApp messages that mirror the event emails (registration confirmed, reminder).
 * Pure functions, English only, so they are easy to test. The footer is the shared CSC footer.
 */
import { greetingName } from "@/lib/greeting-name";
import { CSC_WHATSAPP_FOOTER } from "@/lib/services/community-pulse";

const CONTACT_EMAIL = "coimbatorestartupcommunity@gmail.com";
const SITE = "https://csc.logicintelligencetechnologies.in";

export type EventMessageInput = {
  name?: string;
  eventTitle?: string;
  dateRange?: string;
  venue?: string;
  reference?: string;
  email?: string;
  isMember?: boolean;
};

/** p***@example.com: enough for the person to recognise their address, not enough to expose it. */
export function maskEmail(email: string | undefined): string {
  const value = (email || "").trim();
  const at = value.indexOf("@");
  if (at < 1) return "";
  return `${value[0]}***${value.slice(at)}`;
}

function firstName(name: string | undefined): string {
  return greetingName(name);
}

function detailLines(i: EventMessageInput): string[] {
  return [
    i.dateRange ? `📅 ${i.dateRange}` : "",
    i.venue ? `📍 ${i.venue}` : "",
    i.reference ? `🧾 Reference: *${i.reference}*` : "",
  ].filter(Boolean);
}

/** Sent right after payment (or free registration) is confirmed. */
export function buildRegistrationConfirmedMessage(i: EventMessageInput): string {
  const masked = maskEmail(i.email);
  return [
    "✅ *Registration confirmed*",
    "",
    `Hello *${firstName(i.name)}*, your registration for *${i.eventTitle || "the event"}* is confirmed. We look forward to seeing you.`,
    "",
    ...detailLines(i),
    "",
    masked
      ? `🎟️ Your QR entry pass has been emailed to ${masked}. Please show it at the entrance for check-in.`
      : "🎟️ Your QR entry pass has been emailed to you. Please show it at the entrance for check-in.",
    `The same pass can be viewed and downloaded any time at ${SITE}/profile/events (sign in with the same email).`,
    "",
    `Questions? Reply here or write to ${CONTACT_EMAIL}.`,
    "",
    CSC_WHATSAPP_FOOTER,
  ].filter((line, idx, all) => !(line === "" && all[idx - 1] === "")).join("\n").replace(/\n{3,}/g, "\n\n");
}

/** Sent ahead of the event. */
export function buildEventReminderMessage(i: EventMessageInput): string {
  return [
    `⏰ *Reminder: ${i.eventTitle || "your event"}*`,
    "",
    `Hello *${firstName(i.name)}*, your event is coming up soon.`,
    "",
    ...detailLines(i),
    "",
    `Please keep your QR entry pass ready (from your confirmation email, or at ${SITE}/profile/events) and arrive about 10 minutes early for a smooth check-in.`,
    "",
    `Need help? Reply here or write to ${CONTACT_EMAIL}.`,
    "",
    CSC_WHATSAPP_FOOTER,
  ].join("\n").replace(/\n{3,}/g, "\n\n");
}
