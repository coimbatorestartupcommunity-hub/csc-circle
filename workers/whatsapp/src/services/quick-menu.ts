import { CSC_WHATSAPP_FOOTER } from "../utils/message-template.js";

export type SupportedLanguage = "en" | "tanglish";

/**
 * WhatsApp Interactive Quick Navigation Menu
 * Provides fast 1-tap/1-reply navigation for events, digital passes, matchmaking, ideas, and support.
 */
export function formatQuickMenu(language: SupportedLanguage = "en"): string {

  if (language === "tanglish") {
    return (
      `🌟 *CSC Circle WhatsApp — Quick Menu & Options*\n\n` +
      `Vanakkam! Neenga thedura details-ku keezhe irukura number or keyword-ah reply pannunga:\n\n` +
      `1️⃣ *Upcoming Events* (Reply *1* or *EVENTS*)\n` +
      `   Adutha meetups, workshops & venue details.\n\n` +
      `2️⃣ *My Pass & Digital ID* (Reply *2* or *PASS*)\n` +
      `   Unga membership card & event QR entry ticket.\n\n` +
      `3️⃣ *Founder Matchmaking* (Reply *3* or *MATCH <sector>*)\n` +
      `   Find co-founders, startups & tech partners in Kovai.\n\n` +
      `4️⃣ *Suggest Meetup Idea* (Reply *4* or *IDEA <your text>*)\n` +
      `   Next event-la enna topics venum-nu share pannunga.\n\n` +
      `5️⃣ *Official WhatsApp Group* (Reply *5* or *COMMUNITY*)\n` +
      `   Join CSC verified founder network group.\n\n` +
      `6️⃣ *Human Support / Help* (Reply *6* or *SUPPORT*)\n` +
      `   Connect directly with CSC core organizers.\n\n` +
      `💡 _Or simple-ah unga question-ah text message-ah send pannunga, instant-ah answer panren!_\n\n` +
      CSC_WHATSAPP_FOOTER
    );
  }

  // Default English
  return (
    `🌟 *Coimbatore Startup Community (CSC Circle) — Quick Navigation*\n\n` +
    `Welcome! Please reply with an option number or keyword to explore:\n\n` +
    `1️⃣ *Upcoming Meetups & Workshops* (Reply *1* or *EVENTS*)\n` +
    `   View scheduled offline sessions, speaker details & RSVPs.\n\n` +
    `2️⃣ *Digital Member ID & Event Passes* (Reply *2* or *PASS*)\n` +
    `   Retrieve your active membership pass & event gate QR code.\n\n` +
    `3️⃣ *Founder & Co-Founder Matchmaking* (Reply *3* or *MATCH <sector>*)\n` +
    `   Discover builders, startups, and tech collaborators in Coimbatore.\n\n` +
    `4️⃣ *Suggest an Event Idea / Feedback* (Reply *4* or *IDEA <suggestion>*)\n` +
    `   Tell us what topics, speakers, or workshops you want next.\n\n` +
    `5️⃣ *Official Community Group* (Reply *5* or *COMMUNITY*)\n` +
    `   Join our verified WhatsApp Group and social channels.\n\n` +
    `6️⃣ *Human Support & Organizers* (Reply *6* or *SUPPORT*)\n` +
    `   Escalate an inquiry directly to the CSC organizing committee.\n\n` +
    `💡 _You can also type any general question in plain English, Tamil, or Tanglish at any time!_\n\n` +
    CSC_WHATSAPP_FOOTER
  );
}
