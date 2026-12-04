import { getSupabase } from "./live-queries.js";
import { CSC_WHATSAPP_FOOTER } from "../utils/message-template.js";
import { logger } from "../utils/logger.js";
import type { WhatsAppMessenger } from "./whatsapp-client.js";

export type PulseLanguage = "en" | "tanglish";

/**
 * Formats the Bi-Weekly Sunday 10:00 AM Community Pulse & Founder Check-in prompt.
 * Focuses on:
 * 1. Monthly startup milestones & wins.
 * 2. Real roadblocks/problems where the community can help.
 * 3. Next meetup topic & format ideas (Reply IDEA <topic>).
 * 4. Monthly onboarding/feedback survey form (with notice to ignore if already submitted).
 */
export function formatBiWeeklyCommunityPulse(lang: PulseLanguage = "en"): string {

  if (lang === "tanglish") {
    return (
      `🌟 *CSC Circle — Fortnightly Founder Pulse & Community Check-In* 🚀\n\n` +
      `Vanakkam Founders! Ungaloda startup journey indha month epdi pogudhu-nu therinjuka aavala irukkom:\n\n` +
      `1️⃣ *Indha month enna pudhusa build / launch panneenga?*\n` +
      `   Customer wins, product milestones or revenue updates irundha share pannunga!\n\n` +
      `2️⃣ *Startup-la edhavadhu hurdles / problems face panreengala?*\n` +
      `   Tech architecture, funding or hiring blockers irundha sollunga, namma CSC network mentors kooda connect pannalam.\n\n` +
      `3️⃣ *Next Offline Meetup-ku enna topics & speakers venum?*\n` +
      `   Unga ideas-ah share panna: *IDEA <your topic>* nu reply pannunga!\n\n` +
      `4️⃣ *Monthly Community Feedback Survey:*\n` +
      `   Help us make CSC even better:\n` +
      `   🔗 https://csc.logicintelligencetechnologies.in/survey/member-onboarding\n` +
      `   _(Note: Neenga already indha survey fill pannirundha, please ignore this link!)_\n\n` +
      `Have a great productive week ahead!\n\n` +
      CSC_WHATSAPP_FOOTER
    );
  }

  // Default English
  return (
    `🌟 *Coimbatore Startup Community (CSC Circle) — Fortnightly Pulse Check-In* 🚀\n\n` +
    `Hello Founders & Builders! As part of our fortnightly community check-in, we would love to know how your entrepreneurial journey is shaping up this month:\n\n` +
    `1️⃣ *What did you build, launch, or achieve recently?*\n` +
    `   Share your latest product milestones, customer wins, or hiring updates with the community!\n\n` +
    `2️⃣ *Are you facing any startup roadblocks or challenges?*\n` +
    `   Whether it's go-to-market traction, tech architecture, funding, or hiring—let us know so fellow CSC founders & mentors can support you.\n\n` +
    `3️⃣ *What topics or speaker sessions do you want in our next offline meetup?*\n` +
    `   Suggest topics directly by replying: *IDEA <your suggested topic or format>*\n\n` +
    `4️⃣ *Monthly Community Pulse Survey:*\n` +
    `   Help shape upcoming CSC initiatives, workshops, and founder perks:\n` +
    `   🔗 https://csc.logicintelligencetechnologies.in/survey/member-onboarding\n` +
    `   _(Note: If you have already completed this survey, please feel free to disregard this link!)_\n\n` +
    `Keep building and innovating from Coimbatore!\n\n` +
    CSC_WHATSAPP_FOOTER
  );
}

/**
 * Dispatches the Bi-Weekly Community Pulse message to opted-in community members.
 */
export async function dispatchBiWeeklyCommunityPulse(
  messenger: WhatsAppMessenger,
  targetPhones?: string[]
): Promise<{ dispatched: number; errors: number }> {
  const sb = getSupabase();
  let phones = targetPhones || [];

  if (phones.length === 0) {
    try {
      const { data: claims } = await sb
        .from("membership_claims")
        .select("whatsapp")
        .not("whatsapp", "is", null)
        .limit(100);

      if (claims && claims.length > 0) {
        phones = claims
          .map((c) => (c.whatsapp || "").replace(/[^0-9]/g, ""))
          .filter((p) => p.length >= 10);
      }
    } catch (err) {
      logger.error("Failed to query recipient phones for pulse dispatch", { error: err });
    }
  }

  if (phones.length === 0) {
    logger.warn("No recipient phones available for pulse broadcast");
    return { dispatched: 0, errors: 0 };
  }

  const message = formatBiWeeklyCommunityPulse("en");
  let dispatched = 0;
  let errors = 0;

  for (const phone of phones) {
    try {
      const chatId = phone.includes("@") ? phone : `${phone}@c.us`;
      const res = await messenger.sendTextMessage(chatId, message);
      if (res.success) {
        dispatched++;
      } else {
        errors++;
      }
    } catch (e) {
      errors++;
      logger.error("Error dispatching pulse message", { error: e, phone });
    }
  }

  logger.info("Bi-weekly community pulse dispatch completed", { dispatched, errors });
  return { dispatched, errors };
}
