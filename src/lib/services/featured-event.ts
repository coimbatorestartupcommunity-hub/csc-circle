/**
 * Single source of truth for what the WhatsApp agent may say about the
 * Women Entrepreneurs Networking Meet. Only confirmed facts live here.
 * Anything not listed (speakers, street address, capacity, refunds) is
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

/** The confirmed run of show for the evening: [time, what happens]. Shown on the event page and by the WhatsApp agent. */
export const FEATURED_EVENT_AGENDA: ReadonlyArray<readonly [string, string]> = [
  ["4:00 – 4:05 PM", "Welcome Address & Welcome Drinks"],
  ["4:05 – 4:15 PM", "Introduction to CSC & CSC Team Introduction"],
  ["4:15 – 4:18 PM", "Introduction to She Builds Coimbatore"],
  ["4:18 – 4:21 PM", "Introduction to Rotaract Club"],
  ["4:21 – 4:25 PM", "Explanation of the Event Flow"],
  ["4:25 – 4:35 PM", "Batch 1: Introduction of Entrepreneurs (1–5)"],
  ["4:35 – 4:40 PM", "Q&A Session – Batch 1"],
  ["4:40 – 4:50 PM", "Batch 2: Introduction of Entrepreneurs (6–10)"],
  ["4:50 – 4:55 PM", "Q&A Session – Batch 2"],
  ["4:55 – 5:05 PM", "Batch 3: Introduction of Entrepreneurs (11–15)"],
  ["5:05 – 5:10 PM", "Q&A Session – Batch 3"],
  ["5:10 – 5:20 PM", "Snack Break (Spring Rolls / Podi Idly)"],
  ["5:20 – 5:30 PM", "Batch 4: Introduction of Entrepreneurs (16–20)"],
  ["5:30 – 5:35 PM", "Q&A Session – Batch 4"],
  ["5:35 – 5:45 PM", "Batch 5: Introduction of Entrepreneurs (21–25)"],
  ["5:45 – 5:50 PM", "Q&A Session – Batch 5"],
  ["5:50 – 6:00 PM", "Batch 6: Introduction of Entrepreneurs (26–30)"],
  ["6:00 – 6:05 PM", "Q&A Session – Batch 6"],
  ["6:05 – 6:15 PM", "Short Break"],
  ["6:15 – 6:30 PM", "Open Networking Discussion"],
  ["6:30 – 6:40 PM", "Event Review & Feedback Session"],
  ["6:40 – 6:45 PM", "Vote of Thanks"],
  ["6:45 – 7:00 PM", "Group Photography & Gift Hamper Distribution"],
];

/** Plain agenda lines, one per slot, for prompts and text. */
function agendaPlainLines(): string[] {
  return FEATURED_EVENT_AGENDA.map(([time, what]) => `${time}: ${what}`);
}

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
      "Ungal seat-a reserve panna *BOOK* nu reply pannunga — oru nimishathula mudinjidum. Full schedule paaka *AGENDA* nu reply pannunga.",
      "",
    ];
  }
  return [
    `⭐ *You're Invited — ${e.title}*`,
    `📅 ${e.dateLabel} · ${e.timeLabel}`,
    `📍 ${e.venue}  |  🎟️ ${e.feeLabel}`,
    "",
    "Will you be joining us? Meet Coimbatore's women founders and changemakers, and walk away with new connections and collaborations.",
    "Reply *BOOK* to reserve your seat. It takes under a minute. Reply *AGENDA* to see the full schedule.",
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
- Entry fee: ${e.feeLabel}. Payment is online through our secure checkout (UPI, cards, netbanking, wallets); the QR entry pass is emailed after payment.
- Register here: ${e.url}
- Booking in this chat: anyone can say they want to register (for example "I want to register for the women's event") or send BOOK, and the system guides them. Members reply BOOK <number> CONFIRM; people who are not members reply BOOK <number> CONFIRM <full name>, <email>. They then get a secure payment link, and the QR pass and receipt are emailed after payment. Do not collect payment details yourself and never ask for card numbers or OTPs.
- After payment the attendee gets a confirmation email with the QR pass, a WhatsApp confirmation, and a reminder before the event. If money was deducted but nothing arrived within 30 minutes, ask them to check spam, then email ${e.contactEmail} with the payment reference.
- Give these event details in English or Tanglish (Tamil in English letters) to match the user. Never use Tamil script.
- Agenda for the evening (confirmed):
${agendaPlainLines().map((l) => `  ${l}`).join("\n")}
- ONLY the facts above are confirmed. If asked about speakers, exact street address, seating capacity, refunds or anything else not listed, say it has not been announced yet and suggest ${e.contactEmail}. Never invent details.

`;
}

const EVENT_INTENT = /(women|woman|ladies|she\s*builds|rotaract|networking\s*meet|₹?\s*799)/i;

/** Deterministic answer, in English or Tanglish. Returns null if the message is not about the event. */
const AGENDA_INTENT = /\b(agenda|schedule|programme|program|timetable|timeline|itinerary|run of show|event flow)\b/i;

/** The full schedule as a WhatsApp message. */
export function featuredEventAgendaMessage(lang: AgentLanguage = "en"): string {
  const e = FEATURED_EVENT;
  const rows = FEATURED_EVENT_AGENDA.map(([time, what]) => `🕓 *${time}*\n      ${what}`);
  const intro =
    lang === "tanglish"
      ? [`📋 *${e.title} — Agenda*`, `📅 ${e.dateLabel} · 📍 ${e.venue}`, ""]
      : [`📋 *${e.title} — Agenda*`, `📅 ${e.dateLabel} · 📍 ${e.venue}`, ""];
  const outro =
    lang === "tanglish"
      ? ["", `Register panna: ${e.url}`, "Seat reserve panna *BOOK* nu reply pannunga."]
      : ["", `Register: ${e.url}`, "Reply *BOOK* to reserve your seat."];
  return [...intro, ...rows, ...outro, "", CSC_WHATSAPP_FOOTER].join("\n");
}

export function answerFeaturedEventQuestion(prompt: string, lang: AgentLanguage = "en", now: Date = new Date()): string | null {
  if (!isFeaturedEventActive(now)) return null;
  // The full schedule, when someone asks for the agenda (alone, or about this event).
  if (AGENDA_INTENT.test(prompt) && (EVENT_INTENT.test(prompt) || /\b(event|meetup|meet|agenda)\b/i.test(prompt))) {
    return featuredEventAgendaMessage(lang);
  }
  if (!EVENT_INTENT.test(prompt)) return null;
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
          `Full agenda paaka *AGENDA* nu reply pannunga. Speakers, exact address pola vera details innum announce aagala. Questions-ku: ${e.contactEmail}`,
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
          `Reply *AGENDA* to see the full schedule for the evening. Other details (speakers, exact address) have not been announced yet. Questions: ${e.contactEmail}`,
        ];
  return [...body, "", CSC_WHATSAPP_FOOTER].join("\n");
}
