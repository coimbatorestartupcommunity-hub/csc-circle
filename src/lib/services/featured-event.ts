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

type Lang = "en" | "ta" | "tanglish";

/** Highlighted lines shown above the generic /events reply. Empty once the event is over. */
export function featuredEventHighlight(lang: Lang, now: Date = new Date()): string[] {
  if (!isFeaturedEventActive(now)) return [];
  const e = FEATURED_EVENT;
  if (lang === "ta") {
    return [
      `⭐ *${e.title}*`,
      `📅 19 டிசம்பர் 2026 (சனி) · மாலை 4:00 – 7:00`,
      `📍 ${e.venue}`,
      `🎟️ ₹799 (உணவு உட்பட)`,
      `பதிவு: ${e.url}`,
      "",
    ];
  }
  if (lang === "tanglish") {
    return [
      `⭐ *${e.title}*`,
      `📅 19 Dec 2026 (Saturday) · 4:00 – 7:00 PM`,
      `📍 ${e.venue}`,
      `🎟️ ₹799 (food included)`,
      `Register: ${e.url}`,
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
- Members can also reply BOOK on WhatsApp to get a secure payment link.
- ONLY the facts above are confirmed. If asked about speakers, agenda, exact street address, seating capacity, refunds or anything else not listed, say it has not been announced yet and suggest ${e.contactEmail}. Never invent details.

`;
}

const EVENT_INTENT = /(women|woman|ladies|she\s*builds|rotaract|networking\s*meet|₹?\s*799|மகளிர்|பெண்கள்)/i;

/** Deterministic answer (used when AI providers are unavailable). Returns null if not about the event. */
export function answerFeaturedEventQuestion(prompt: string, lang: Lang, now: Date = new Date()): string | null {
  if (!isFeaturedEventActive(now) || !EVENT_INTENT.test(prompt)) return null;
  const e = FEATURED_EVENT;
  const body =
    lang === "ta"
      ? [
          `👋 *${e.title}*`,
          "மகளிர் தொழில்முனைவோர், நிறுவனர்கள் மற்றும் மாற்றத்தை உருவாக்குபவர்கள் சந்தித்து, யோசனைகளைப் பகிர்ந்து, இணைந்து வளர ஒரு மாலை.",
          "",
          "📅 19 டிசம்பர் 2026 (சனி), மாலை 4:00 – 7:00",
          `📍 ${e.venue}`,
          "🎟️ நுழைவுக் கட்டணம் ₹799 (உணவு உட்பட)",
          `🤝 நடத்துபவர்கள்: ${e.organisers.join(" × ")}`,
          "",
          `பதிவு செய்ய: ${e.url}`,
          `மற்ற விவரங்கள் இன்னும் அறிவிக்கப்படவில்லை. கேள்விகளுக்கு: ${e.contactEmail}`,
        ]
      : lang === "tanglish"
        ? [
            `👋 *${e.title}*`,
            "Women founders, entrepreneurs & changemakers meet panni, ideas share panni, serndhu build panna oru evening.",
            "",
            "📅 19 Dec 2026 (Saturday), 4:00 – 7:00 PM",
            `📍 ${e.venue}`,
            "🎟️ Entry fee ₹799 (food included)",
            `🤝 Organisers: ${e.organisers.join(" × ")}`,
            "",
            `Register panna: ${e.url}`,
            `Vera details innum announce aagala. Questions-ku: ${e.contactEmail}`,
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
