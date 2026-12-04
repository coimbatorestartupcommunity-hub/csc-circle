/**
 * Single source of truth for what the WhatsApp agent may say about the
 * Women Entrepreneurs Networking Meet. Only confirmed facts live here.
 * Anything not listed (speakers, agenda, street address, capacity, refunds) is
 * deliberately NOT stated, and the agent is told to say it is not announced yet.
 */
import { CSC_WHATSAPP_FOOTER } from "@/lib/services/community-pulse";

export const FEATURED_EVENT = {
  slug: "women-entrepreneurs-networking-meet",
  title: "Women Entrepreneurs Networking Meet",
  tagline: "Connect · Collaborate · Grow",
  dateLabel: "Saturday, 19 December 2026",
  timeLabel: "4:00 PM to 7:00 PM (evening session)",
  venue: "Living Room, Coimbatore",
  feeLabel: "₹799 per attendee (food included)",
  organisers: ["Coimbatore Startup Community", "Rotaract Club of Coimbatore Texcity", "She Builds Coimbatore"],
  endsAt: "2026-12-19T19:00:00+05:30",
  url: "https://csc.logicintelligencetechnologies.in/events/women-entrepreneurs-networking-meet",
  contactEmail: "coimbatorestartupcommunity@gmail.com",
} as const;

export function isFeaturedEventActive(now: Date = new Date()): boolean {
  return now.getTime() < Date.parse(FEATURED_EVENT.endsAt);
}

export type AgentLanguage = "en" | "tanglish";

/** Highlighted lines shown above the generic /events reply. Empty once the event is over. */
export function featuredEventHighlight(lang: AgentLanguage = "en", now: Date = new Date()): string[] {
  if (!isFeaturedEventActive(now)) return [];
  const e = FEATURED_EVENT;
  if (lang === "tanglish") {
    return [
      `⭐ *${e.title}*`,
      `📅 ${e.dateLabel} · ${e.timeLabel}`,
      `📍 ${e.venue}`,
      `🎟️ ${e.feeLabel}`,
      `Register panna: ${e.url}`,
      "",
    ];
  }
  return [
    `⭐ *${e.title}*`,
    `📅 ${e.dateLabel} · ${e.timeLabel}`,
    `📍 ${e.venue}`,
    `🎟️ ${e.feeLabel}`,
    `Register: ${e.url}`,
    "",
  ];
}

/**
 * A short, inviting pitch used under the quick navigation menu and above the booking list while the event
 * is open. It asks the question first, then makes the next step one reply away.
 */
export function featuredEventInvite(lang: AgentLanguage = "en", now: Date = new Date()): string[] {
  if (!isFeaturedEventActive(now)) return [];
  const e = FEATURED_EVENT;
  if (lang === "tanglish") {
    return [
      `⭐ *Special Invite — ${e.title}*`,
      `📅 ${e.dateLabel} · ${e.timeLabel}`,
      `📍 ${e.venue}  |  🎟️ ${e.feeLabel}`,
      "",
      "Neenga varreengala? Kovai-oda inspiring women founders-a meet panni, puthu connections & collaborations uruvaakka namma kooda serunga.",
      "Ungal seat-a reserve panna *BOOK* nu reply pannunga — oru nimishathula mudinjidum.",
      "",
    ];
  }
  return [
    `⭐ *You're Invited — ${e.title}*`,
    `📅 ${e.dateLabel} · ${e.timeLabel}`,
    `📍 ${e.venue}  |  🎟️ ${e.feeLabel}`,
    "",
    "Will you be joining us? Meet Coimbatore's women founders and changemakers, and walk away with new connections and collaborations.",
    "Reply *BOOK* to reserve your seat. It takes under a minute.",
    "",
  ];
}

/** Block appended to the AI system prompt. Includes the "do not guess" rule. */
export function featuredEventPromptSection(now: Date = new Date()): string {
  if (!isFeaturedEventActive(now)) return "";
  const e = FEATURED_EVENT;
  return `### Featured Upcoming Event: ${e.title}
- Co-organised by ${e.organisers.join(", ")}. Tagline: "${e.tagline}".
- An evening for women founders, entrepreneurs and changemakers to meet, share ideas and build together.
- Date: ${e.dateLabel}. Time: ${e.timeLabel}. Venue: ${e.venue}.
- Entry fee: ${e.feeLabel}. Payment is online through Razorpay (UPI, cards, netbanking, wallets); the QR entry pass is emailed after payment.
- Register here: ${e.url}
- Booking in this chat: anyone can say they want to register (for example "I want to register for the women's event") or send BOOK, and the system guides them. Members reply BOOK <number> CONFIRM; people who are not members reply BOOK <number> CONFIRM <full name>, <email>. They then get a secure Razorpay payment link, and the QR pass and receipt are emailed after payment. Do not collect payment details yourself and never ask for card numbers or OTPs.
- After payment the attendee gets a confirmation email with the QR pass, a WhatsApp confirmation, and a reminder before the event. If money was deducted but nothing arrived within 30 minutes, ask them to check spam, then email ${e.contactEmail} with the payment reference.
- Give these event details in English or Tanglish (Tamil in English letters) to match the user. Never use Tamil script.
- ONLY the facts above are confirmed. If asked about speakers, agenda, exact street address, seating capacity, refunds or anything else not listed, say it has not been announced yet and suggest ${e.contactEmail}. Never invent details.

`;
}

const EVENT_INTENT = /(women|woman|ladies|she\s*builds|rotaract|networking\s*meet|₹?\s*799)/i;

/** Deterministic answer, in English or Tanglish. Returns null if the message is not about the event. */
export function answerFeaturedEventQuestion(prompt: string, lang: AgentLanguage = "en", now: Date = new Date()): string | null {
  if (!isFeaturedEventActive(now) || !EVENT_INTENT.test(prompt)) return null;
  const e = FEATURED_EVENT;
  const body =
    lang === "tanglish"
      ? [
          `👋 *${e.title}*`,
          "Women founders, entrepreneurs & changemakers onna meet panni, ideas share panni, serndhu build panna oru evening.",
          "",
          `📅 ${e.dateLabel}, ${e.timeLabel}`,
          `📍 ${e.venue}`,
          `🎟️ Entry fee: ${e.feeLabel}`,
          `🤝 Organisers: ${e.organisers.join(" × ")}`,
          "",
          `Register panna: ${e.url}`,
          `Speakers, agenda, exact address pola vera details innum announce aagala. Questions-ku: ${e.contactEmail}`,
        ]
      : [
          `👋 *${e.title}*`,
          "An evening for women founders, entrepreneurs and changemakers to meet, share ideas and build together.",
          "",
          `📅 ${e.dateLabel}, ${e.timeLabel}`,
          `📍 ${e.venue}`,
          `🎟️ Entry fee: ${e.feeLabel}`,
          `🤝 Organised by ${e.organisers.join(" × ")}`,
          "",
          `Register: ${e.url}`,
          `Other details (speakers, agenda, exact address) have not been announced yet. Questions: ${e.contactEmail}`,
        ];
  return [...body, "", CSC_WHATSAPP_FOOTER].join("\n");
}
