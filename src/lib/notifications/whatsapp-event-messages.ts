/**
 * Professional WhatsApp messages that mirror the event emails (registration confirmed, reminder).
 * Pure functions, English only, so they are easy to test. The footer is the shared CSC footer.
 */
import { CSC_WHATSAPP_FOOTER } from "@/lib/whatsapp/footer";

const CONTACT_EMAIL = "coimbatorestartupcommunity@gmail.com";
const SITE = "https://csc.logicintelligencetechnologies.in";

export type EventMessageInput = {
  name?: string;
  eventTitle?: string;
  dateRange?: string;
  venue?: string;
  reference?: string;
  email?: string;
  /** An online event: the pass is used for the online check-in, not at an entrance. */
  online?: boolean;
};

/** p•••@example.com: enough for the person to recognise their address, not enough to expose it. */
export function maskEmail(email: string | undefined): string {
  const value = (email || "").trim();
  const at = value.indexOf("@");
  if (at < 1) return "";
  return `${value[0]}•••${value.slice(at)}`;
}

function attendeeName(name: string | undefined): string {
  return (name || "").trim() || "there";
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
    `Hello *${attendeeName(i.name)}*, your registration for *${i.eventTitle || "the event"}* is confirmed. We look forward to seeing you.`,
    "",
    ...detailLines(i),
    "",
    `🎟️ Your QR entry pass has been emailed to ${masked || "you"}. ${i.online ? "Please use it for the online check-in, which opens one hour before the session." : "Please show it at the entrance for check-in."}`,
    `The same pass can be viewed and downloaded any time at ${SITE}/profile/events (sign in with the same email).`,
    "",
    `Questions? Reply here or write to ${CONTACT_EMAIL}.`,
    "",
    CSC_WHATSAPP_FOOTER,
  ].filter((line, idx, all) => !(line === "" && all[idx - 1] === "")).join("\n").replace(/\n{3,}/g, "\n\n");
}

/** Sent after the event to people who checked in. */
export function buildEventReviewMessage(i: Pick<EventMessageInput, "name" | "eventTitle">): string {
  return [
    "⭐ *How was the event?*",
    "",
    `Hello *${attendeeName(i.name)}*, thank you for attending *${i.eventTitle || "our event"}*.`,
    "",
    "Please share your *rating* and *feedback*. It helps us plan better events:",
    `${SITE}/profile/reviews`,
    "",
    CSC_WHATSAPP_FOOTER,
  ].join("\n");
}

/** Sent to attendees when the collaboration page about their event is published. */
export function buildCollaborationPublishedMessage(i: { name?: string; title: string; slug: string }): string {
  return [
    "🤝 *Your event story is live*",
    "",
    `Hello *${attendeeName(i.name)}*, the page about *${i.title}* is now on the CSC Circle website.`,
    "",
    "See the *highlights*, *photos* and *partners* of the event you attended:",
    `${SITE}/collaborations/${i.slug}`,
    "",
    CSC_WHATSAPP_FOOTER,
  ].join("\n");
}

/** Sent when the date, time or venue of an event changes. Same words as the approved template csc_event_update. */
export function buildEventUpdatedMessage(i: EventMessageInput): string {
  return [
    "📢 *Event details changed*",
    "",
    `Hello *${attendeeName(i.name)}*, the details of *${i.eventTitle || "your event"}* have changed. Please note the new details.`,
    "",
    `📅 *Date and time:* ${i.dateRange || "See the event page"}`,
    `📍 *Venue:* ${i.venue || "See the event page"}`,
    "",
    "Your registration and entry pass remain valid.",
    "",
    CSC_WHATSAPP_FOOTER,
  ].join("\n");
}

/** Sent when the organisers cancel an event. Same words as the approved template csc_event_cancelled. */
export function buildEventCancelledMessage(i: EventMessageInput): string {
  return [
    "❌ *Event cancelled*",
    "",
    `Hello *${attendeeName(i.name)}*, we are sorry to tell you that *${i.eventTitle || "your event"}*, planned for ${i.dateRange || "the published date"}, has been *cancelled*.`,
    "",
    "If you paid for this event, your payment will be refunded to the original payment method.",
    "",
    "For any questions, please reply to this message.",
    "",
    CSC_WHATSAPP_FOOTER,
  ].join("\n");
}

/** Sent ahead of the event. */
export function buildEventReminderMessage(i: EventMessageInput): string {
  return [
    `⏰ *Reminder: ${i.eventTitle || "your event"}*`,
    "",
    `Hello *${attendeeName(i.name)}*, your event is coming up soon.`,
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
