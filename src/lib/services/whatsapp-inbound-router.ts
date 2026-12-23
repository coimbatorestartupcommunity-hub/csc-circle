import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { formatBiWeeklyCommunityPulse, CSC_WHATSAPP_FOOTER } from "@/lib/services/community-pulse";
import { dispatchTeamWhatsAppAlert } from "@/lib/services/team-alerts";
import { sendWhatsAppTextMessage } from "@/lib/services/whatsapp-gateway";
import { formatForWhatsApp } from "@/lib/notifications/whatsapp-outbox";
import { handleWhatsAppBooking } from "@/lib/services/whatsapp-booking";
import { detectBookingIntent } from "@/lib/services/whatsapp-booking-intent";
import { answerFeaturedEventQuestion, featuredEventHighlight, featuredEventInvite } from "@/lib/services/featured-event";
import { partnerReply } from "@/lib/services/partner-reply";
import { rateLimit } from "@/lib/rate-limit";
import { isWhatsAppUserId, whatsAppAddress } from "@/lib/whatsapp/meta-webhook";
import { askLogic, upcomingEvents } from "@/lib/services/whatsapp-ai";
import { LOGIN_COMMAND, handleWhatsAppLoginRequest } from "@/lib/services/whatsapp-login-code";
import { findEventPassForPhone, formatEventPassReply } from "@/lib/services/whatsapp-event-pass";

export type SupportedLanguage = "en" | "tanglish";

/**
 * Detects whether the user is typing in Pure Tamil script, Tanglish, or English.
 */
export function detectLanguage(text: string): SupportedLanguage {
  if (!text) return "en";

  // 1. Tamil script input: the agent replies in Tanglish (Tamil in English letters), never in Tamil script.
  if (/[\u0B80-\u0BFF]/.test(text)) {
    return "tanglish";
  }

  // 2. Tanglish markers (Tamil phrases/words written in Latin script)
  const tanglishRegex =
    /\b(vanakkam|epdi|eppadi|irukinga|irukenga|irukku|iruku|yenna|enna|ethu|edhu|solunga|solla|pannunga|panna|pannalam|vanga|vaanga|nanba|nanbare|macha|machan|bro|seri|sari|thala|theriyuma|theriyum|illai|illa|ila|eppo|enga|engalukku|ungalukku|namma|nalla|nallaa|super-a|semma|pathu|pathi|paathu|kudunga|kudukanum|varum|varuma|aachu|aagum|aaguma|pesanum|pesalaam|puriyala|puriyudhu|venum|vendaam|kooda|mattum|aarambikalam|epdiyavadhu|kekkura|kekren|thambi|akka|anna)\b/i;

  if (tanglishRegex.test(text)) {
    return "tanglish";
  }

  return "en";
}

export interface InboundRouterInput {
  phone: string;
  text: string;
  messageId?: string;
  isAudio?: boolean;
  /** A photo, file, sticker or location without any text. */
  isMedia?: boolean;
}

export interface InboundRouterResult {
  handled: boolean;
  replyText: string;
  command?: string;
}

const ICE_BREAKER_COMMANDS: Record<string, string> = {
  "upcoming events": "events",
  "book an event ticket": "book",
  "get my event pass": "pass",
  "talk to support": "support",
};

/** True unless WHATSAPP_AGENT_REPLIES is set to off / false / 0 (case-insensitive). */
export function areAgentRepliesEnabled(): boolean {
  const flag = (process.env.WHATSAPP_AGENT_REPLIES ?? "").trim().toLowerCase();
  return !["off", "false", "0", "disabled"].includes(flag);
}

export async function routeInboundWhatsAppMessage(
  input: InboundRouterInput
): Promise<InboundRouterResult> {
  // A phone number in digits, or a WhatsApp user ID when the person hides the number.
  const cleanPhone = whatsAppAddress(input.phone);
  const senderLabel = isWhatsAppUserId(cleanPhone) ? "Number hidden (WhatsApp username)" : `+${cleanPhone}`;
  const trimmed = (input.text || "").trim();
  // Strip optional leading slash or hash (e.g. /menu -> menu, /events -> events, #events -> events)
  const cmdRaw = trimmed.replace(/^[/#!]\s*/, "").trim();
  // The four WhatsApp ice-breaker buttons send these exact phrases; map them to the commands they stand for.
  const cmd = ICE_BREAKER_COMMANDS[cmdRaw.toLowerCase()] ?? cmdRaw;
  const lower = cmd.toLowerCase();
  const lang = detectLanguage(trimmed || cmd);

  // 0. Automatic replies can be switched off (WHATSAPP_AGENT_REPLIES=off), for example while the line has no prepaid
  // balance. Nothing is sent back, but a "LOGIN" request still gets its code because the person asked for it.
  if (!areAgentRepliesEnabled() && !LOGIN_COMMAND.test(cmd)) {
    return { handled: true, replyText: "", command: "AGENT_REPLIES_OFF" };
  }

  // 1. Voice Note / Audio polite refusal (Zero token spend, no Whisper)
  if (input.isAudio) {
    const replyText = [
      "🎙️ *Voice Notes Not Supported*",
      "",
      "Sorry, our automated WhatsApp agent cannot process voice or audio messages. Please send your message as text!",
      "",
      "_Sorry, namma WhatsApp agent-ku voice notes-a purinjukka mudiyaadhu. Dhayavu seidhu ungal message-a text-a anuppunga._",
      "",
      CSC_WHATSAPP_FOOTER,
    ].join("\n");

    await sendReplySafely(cleanPhone, replyText);
    return { handled: true, replyText, command: "VOICE_NOTE" };
  }

  if (input.isMedia || !trimmed) {
    const replyText =
      "📎 I can read *text messages* only. Please type your question, or send *SUPPORT* to reach an organiser.";
    await sendReplySafely(cleanPhone, replyText);
    return { handled: true, replyText, command: "MEDIA" };
  }

  // 1b. Login code requested from WhatsApp ("LOGIN"). Messaging us first opens the 24 hour window, so the code is always delivered.
  if (LOGIN_COMMAND.test(cmd)) {
    const outcome = await handleWhatsAppLoginRequest(cleanPhone);
    if (outcome.sendReply) await sendReplySafely(cleanPhone, outcome.replyText);
    return { handled: true, replyText: outcome.replyText, command: "LOGIN" };
  }

  // 2. Interactive Navigation Menu & Welcome Greetings
  const isGreeting =
    (/^(hi|hello|hey|vanakkam|hai|hoi)\b/i.test(cmd) || /^(வணக்கம்)/u.test(cmd)) &&
    cmd.split(/\s+/).length <= 3;
  const isMenu = /^(menu|start|options|select)$/i.test(cmd) || lower === "0";

  if (isGreeting || isMenu) {
    const replyText = buildMenuText(lang, isGreeting);
    await sendReplySafely(cleanPhone, replyText);
    return { handled: true, replyText, command: isGreeting ? "WELCOME_GREETING_AND_MENU" : "MENU" };
  }

  // 3. Official Slash Commands & Help Menu
  if (/^(help|commands|cmd|\?)$/i.test(cmd)) {
    const replyText =
      lang === "tanglish"
        ? [
            "📋 *CSC Circle Official Commands Guide*",
            "",
            "Endha number, keyword, illa slash command venumnalum send pannalam:",
            "",
            "• *1* or */events* — Upcoming Founder Meetups & Masterclasses",
            "• *2* or */pass* — Digital Membership Card & QR Gate Pass",
            "• *3* or */match <domain>* — Founder & Co-Founder Matchmaking",
            "• *4* or */idea <topic>* — Submit Meetup Topic / Speaker Idea",
            "• *5* or */community* — Official Leadership WhatsApp Group",
            "• *6* or */support* — Connect with Community Organizers",
            "• *7* or */rules* — Community & WhatsApp Group Guidelines",
            "• */menu* — Main Navigation Menu",
            "• */pulse* — Fortnightly Ecosystem Pulse",
            "• *LOGIN* — Website login code-ah WhatsApp-la pera",
            "• */help* — Indha Guide-ah paaka",
            "",
            "💡 *Ask Me Anything:* Namma CSC community, events, membership, or leadership team pathi enna question venumnalum natural-a kekalaam!",
            "",
            CSC_WHATSAPP_FOOTER,
          ].join("\n")
        : [
            "📋 *CSC Circle Official Commands Guide*",
            "",
            "You can send any number, keyword, or slash command anytime:",
            "",
            "• *1* or */events* — View Upcoming Founder Meetups & Masterclasses",
            "• *2* or */pass* — Access Digital Membership Card & QR Entry Pass",
            "• *3* or */match <domain>* — Founder & Co-Founder Matchmaking",
            "• *4* or */idea <topic>* — Submit a Topic or Speaker Suggestion",
            "• *5* or */community* — Join Official Leadership WhatsApp Group",
            "• *6* or */support* — Connect with Community Organizers",
            "• *7* or */rules* — Community & WhatsApp Group Guidelines",
            "• */menu* — Main Navigation Menu",
            "• */pulse* — Fortnightly Ecosystem Pulse",
            "• *LOGIN* — Get your website login code on WhatsApp",
            "• */help* — Show this Commands Guide",
            "",
            "💡 *Ask Me Anything:* You can also ask natural questions about our ecosystem, events, membership, or leadership team!",
            "",
            CSC_WHATSAPP_FOOTER,
          ].join("\n");

    await sendReplySafely(cleanPhone, replyText);
    return { handled: true, replyText, command: "HELP" };
  }

  // 4. Digital Gate Pass & Membership Card Lookup
  if (/^(pass|ticket|my pass|get my pass|my event pass|id|id-card|2)$/i.test(cmd)) {
    // An attendee asking for "pass" first gets their upcoming event pass (QR), found by this WhatsApp number.
    const eventPass = await findEventPassForPhone(cleanPhone);
    if (eventPass) {
      const passReply = formatEventPassReply(eventPass, lang === "tanglish");
      await sendReplySafely(cleanPhone, passReply);
      return { handled: true, replyText: passReply, command: "EVENT_PASS" };
    }
    const passLink = "https://csc.logicintelligencetechnologies.in/profile/id-card";
    const replyText =
      lang === "tanglish"
        ? [
            "🎟️ *CSC Circle — Digital ID & Event Passes*",
            "",
            "Unga verified membership card & dynamic QR entry pass-ah inga access pannunga:",
            `👉 ${passLink}`,
            "",
            "• PDF or image-ah download pannikalam.",
            "• Registration gate-la dynamic QR code kaati instant entry eduthukalam.",
            "",
            CSC_WHATSAPP_FOOTER,
          ].join("\n")
        : [
            "🎟️ *CSC Circle — Digital ID & Event Passes*",
            "",
            `Access your verified membership card and live event check-in passes here:`,
            `👉 ${passLink}`,
            "",
            "• Download it as a PDF or an image.",
            "• Display your dynamic QR code at the registration gate for instant entry.",
            "",
            CSC_WHATSAPP_FOOTER,
          ].join("\n");

    await sendReplySafely(cleanPhone, replyText);
    return { handled: true, replyText, command: "PASS" };
  }

  // 5. Upcoming Events
  if (/^(events|event|1)$/i.test(cmd)) {
    const eventsLink = "https://csc.logicintelligencetechnologies.in/events";
    const tanglish = lang === "tanglish";
    const featured = featuredEventHighlight(tanglish ? "tanglish" : "en");
    const events = await upcomingEvents();
    const list = (events ?? []).flatMap((e) => [`⭐ *${e.title}*`, `📅 ${e.when}`, `🔗 ${e.url}`, ""]);
    const replyText = [
      "📅 *Upcoming CSC Community Events*",
      "",
      ...(list.length ? list : featured),
      ...(events && !events.length && !featured.length
        ? [tanglish ? "Ippo pudhu event edhuvum announce pannala. Announce aanadhum inga paarkalam:" : "No new event has been announced yet. New events appear here first:"]
        : [tanglish ? "Ella events-um inga paarkalam:" : "See all events:"]),
      `👉 ${eventsLink}`,
      ...(list.length || featured.length ? ["", tanglish ? "Ticket book panna *BOOK* nu reply pannunga." : "Reply *BOOK* to book a ticket."] : []),
    ].join("\n");

    await sendReplySafely(cleanPhone, replyText);
    return { handled: true, replyText, command: "EVENTS" };
  }

  // 5b. WhatsApp-native booking: BOOK / REGISTER [n] [CONFIRM] -> secure payment link
  if (/^(book|register)(\s|$)/i.test(cmd)) {
    const replyText = await handleWhatsAppBooking(cleanPhone, cmd, { lang: lang === "tanglish" ? "tanglish" : "en" });
    await sendReplySafely(cleanPhone, replyText);
    return { handled: true, replyText, command: "BOOK" };
  }

  // 6. Idea & Community Feedback Collector
  if (/^idea/i.test(cmd) || cmd === "4") {
    const ideaContent = cmd.replace(/^idea\s*/i, "").trim();

    if (!ideaContent || cmd === "4") {
      const replyText =
        lang === "tanglish"
          ? [
              "💡 *Suggest a Meetup Topic or Speaker*",
              "",
              "Indha format-la reply pannunga:",
              "*/idea <unga topic or speaker suggestion>*",
              "",
              "Example: _/idea B2B SaaS pricing strategy masterclass in Kovai_",
              "",
              "Unga idea direct-a namma 7-member Core Leadership Team-ku pogum!",
              "",
              CSC_WHATSAPP_FOOTER,
            ].join("\n")
          : [
              "💡 *Suggest a Meetup Topic or Speaker*",
              "",
              "Please reply in this format:",
              "*/idea <your topic or speaker suggestion>*",
              "",
              "Example: _/idea Masterclass on B2B SaaS pricing from Coimbatore_",
              "",
              "Your proposal goes straight to our 7-member Leadership Group!",
              "",
              CSC_WHATSAPP_FOOTER,
            ].join("\n");

      await sendReplySafely(cleanPhone, replyText);
      return { handled: true, replyText, command: "IDEA_PROMPT" };
    }

    const ideaRef = `IDEA-${Date.now().toString(36).toUpperCase()}`;

    // Alert the 7-member Core Leadership Team WhatsApp Group & Admin Phones
    await dispatchTeamWhatsAppAlert({
      type: "feedback_submitted",
      title: "New Community Idea Submitted",
      fields: {
        "Reference": ideaRef,
        "Sender Mobile": senderLabel,
        "Idea / Topic": ideaContent,
        "Source": "WhatsApp",
      },
    }).catch(() => {});

    const replyText =
      lang === "tanglish"
        ? [
            `💡 *Thank You for Shaping Our Ecosystem!* (Ref: *${ideaRef}*)`,
            "",
            `Unga idea capture aagi direct-a namma Core Leadership Team-ku routed aagiduchu:`,
            `_"${ideaContent}"_`,
            "",
            "Next offline meetups plan pannumbodhu namma team unga idea-va review pannuvanga.",
            "",
            CSC_WHATSAPP_FOOTER,
          ].join("\n")
        : [
            `💡 *Thank You for Shaping Our Ecosystem!* (Ref: *${ideaRef}*)`,
            "",
            `Your idea has been captured and routed directly to our Core Leadership Team:`,
            `_"${ideaContent}"_`,
            "",
            "Our team will review it when planning the next meetups.",
            "",
            CSC_WHATSAPP_FOOTER,
          ].join("\n");

    await sendReplySafely(cleanPhone, replyText);
    return { handled: true, replyText, command: "IDEA_RECORDED" };
  }

  // 7. Community Group Link
  if (/^(community|group|whatsapp group|link|5)$/i.test(cmd)) {
    const replyText =
      lang === "tanglish"
        ? [
            "👥 *Official CSC Leadership & Community Group*",
            "",
            "Namma verified WhatsApp community network-la join pannunga:",
            "👉 https://chat.whatsapp.com/HGWEu9dm7Jc6C3sH7V1PTB",
            "",
            "Kovai founders, angel investors, and core team kooda direct-a connect aagunga!",
            "",
            CSC_WHATSAPP_FOOTER,
          ].join("\n")
        : [
            "👥 *Official CSC Leadership & Community Group*",
            "",
            "Join our verified community network on WhatsApp:",
            "👉 https://chat.whatsapp.com/HGWEu9dm7Jc6C3sH7V1PTB",
            "",
            "Connect with founders, angel investors, and the core team across Coimbatore!",
            "",
            CSC_WHATSAPP_FOOTER,
          ].join("\n");

    await sendReplySafely(cleanPhone, replyText);
    return { handled: true, replyText, command: "COMMUNITY" };
  }

  // 8. Founder Matchmaking
  if (/^match/i.test(cmd) || cmd === "3") {
    const domain = cmd.replace(/^match\s*/i, "").trim();

    if (!domain || cmd === "3") {
      const replyText =
        lang === "tanglish"
          ? [
              "🤝 *CSC Founder & Co-Founder Matchmaking*",
              "",
              "Industry or tech stack moolama local founders & startups-ah thedunga:",
              "*/match <sector or keyword>*",
              "",
              "Examples: */match AI*, */match SaaS*, */match Agritech*",
              "",
              CSC_WHATSAPP_FOOTER,
            ].join("\n")
          : [
              "🤝 *CSC Founder & Co-Founder Matchmaking*",
              "",
              "Search local founders and startups by industry or tech stack:",
              "*/match <sector or keyword>*",
              "",
              "Examples:",
              "• */match AI*",
              "• */match SaaS*",
              "• */match Agritech*",
              "",
              CSC_WHATSAPP_FOOTER,
            ].join("\n");

      await sendReplySafely(cleanPhone, replyText);
      return { handled: true, replyText, command: "MATCH_GUIDE" };
    }

    const directoryLink = `https://csc.logicintelligencetechnologies.in/directory?q=${encodeURIComponent(domain)}`;
    const replyText =
      lang === "tanglish"
        ? [
            `🔍 *Founders Matching "${domain.toUpperCase()}"*`,
            "",
            `*${domain}* domain-la Kovai founders and startups explore panna:`,
            `👉 ${directoryLink}`,
            "",
            "Specific introduction venuma? Namma organizers kooda pesa */support* reply pannunga.",
            "",
            CSC_WHATSAPP_FOOTER,
          ].join("\n")
        : [
            `🔍 *Founders Matching "${domain.toUpperCase()}"*`,
            "",
            `Explore Coimbatore founders and startups working in *${domain}*:`,
            `👉 ${directoryLink}`,
            "",
            "Looking for a specific introduction? Reply */support* to connect with our organizers.",
            "",
            CSC_WHATSAPP_FOOTER,
          ].join("\n");

    await sendReplySafely(cleanPhone, replyText);
    return { handled: true, replyText, command: "MATCH_SEARCH" };
  }

  // 9. Fortnightly Sunday Community Pulse
  if (/^pulse$/i.test(cmd)) {
    const replyText = formatBiWeeklyCommunityPulse(lang);
    await sendReplySafely(cleanPhone, replyText);
    return { handled: true, replyText, command: "PULSE" };
  }

  // 10. Organizer / Human Support
  if (/^(support|human|admin|helpdesk|contact|6)$/i.test(cmd)) {
    // One alert per person every 10 minutes, so repeated taps do not flood the organisers.
    if (rateLimit(`whatsapp:support:${cleanPhone}`, 1, 10 * 60_000).allowed) {
      await dispatchTeamWhatsAppAlert({
        type: "support_escalated",
        title: "Member Requested Organizer Support",
        fields: {
          "Sender Mobile": senderLabel,
          "Request": trimmed,
        },
      }).catch(() => {});
    }

    const replyText =
      lang === "tanglish"
        ? [
            "📞 *CSC Support*",
            "",
            "Unga request-a namma *organising team*-ku anuppittom.",
            "",
            "✍️ Unga *peyar* and *enna help venum* nu inga type pannunga.",
            "✉️ Illa email pannunga: csc@logicintelligencetechnologies.in",
            "",
            CSC_WHATSAPP_FOOTER,
          ].join("\n")
        : [
            "📞 *CSC Support*",
            "",
            "We have sent your request to our *organising team*.",
            "",
            "✍️ Please type your *name* and *what you need help with* here.",
            "✉️ Or email us: csc@logicintelligencetechnologies.in",
            "",
            CSC_WHATSAPP_FOOTER,
          ].join("\n");

    await sendReplySafely(cleanPhone, replyText);
    return { handled: true, replyText, command: "SUPPORT" };
  }

  // 11. Official Community & WhatsApp Group Guidelines
  if (/^(guidelines|rules|code of conduct|group rules|community guidelines|7)$/i.test(cmd)) {
    const guidelinesUrl = "https://csc.logicintelligencetechnologies.in/community-guidelines";
    const replyText =
      lang === "tanglish"
        ? [
            "📜 *CSC Circle — Official Community & WhatsApp Group Guidelines*",
            "✨ *Connect • Build • Grow — High Signal, Zero Noise*",
            "",
            "Kovai founders, builders & investors-ku oru high-trust ecosystem maintain panna, members indha rules strictly follow pannanum:",
            "",
            "✅ *ALLOWED & ENCOURAGED:*",
            "• *New Member Intro:* Join pannadhume unga name, startup/idea, solve panra problem & collaboration requirements share pannunga.",
            "• *Startup Showcases:* Product launches, traction updates & peer UI/UX feedback requests.",
            "• *Genuine Opportunities:* Verified startup meetups, pitch fests, hackathons & seed grants (TANSEED, SISFS).",
            "• *Tactical Discussions:* PMF, hiring, regulatory compliance & fundraising discussions.",
            "",
            "❌ *STRICTLY PROHIBITED:*",
            "• 🚫 *No Direct Sales Pitches:* No commercial flyers, discount coupons, or treating the group as a sales funnel.",
            "• 🚫 *No Unrelated Group Links:* Third-party WhatsApp/Telegram links, promotional invites, politics or religion strictly banned.",
            "• 🚫 *No Unsolicited Private DMs:* Group-la prior consent illama members-ku cold DMs pitch pannakudathu.",
            "• 🚫 *No MLM, Crypto, or Scams:* Zero tolerance for get-rich-quick schemes or crypto speculation.",
            "",
            "⚖️ *3-Stage Moderation Protocol:*",
            "1️⃣ *Stage 1:* Written warning & removal of offending post.",
            "2️⃣ *Stage 2:* 30-day suspension & temporary event pass revocation.",
            "3️⃣ *Stage 3:* Permanent Digital ID cancellation & ecosystem ban.",
            "",
            `🔗 Read Complete Guidelines: ${guidelinesUrl}`,
            "",
            CSC_WHATSAPP_FOOTER,
          ].join("\n")
        : [
            "📜 *CSC Circle — Official Community & WhatsApp Group Guidelines*",
            "✨ *Connect • Build • Grow — High Signal, Zero Noise*",
            "",
            "To preserve an authentic, trusted, high-value ecosystem for Coimbatore founders, builders, and investors, all members adhere to our official code of conduct:",
            "",
            "✅ *ALLOWED & ENCOURAGED:*",
            "• *Member Introductions:* Share your name, current venture or concept stage, problem being solved, and collaboration needs.",
            "• *Startup Showcases:* Share progress, request authentic founder feedback, UI/UX audits, and beta testers.",
            "• *Ecosystem Opportunities:* Share verified startup meetups, pitch arenas, incubator calls, and government grant schemes (TANSEED, SISFS).",
            "• *Founder Discourse:* Tactical discussions on PMF, unit economics, fundraising, and regional policies.",
            "",
            "❌ *STRICTLY PROHIBITED:*",
            "• 🚫 *No Direct Advertising or Sales Pitches:* No commercial sales flyers, generic discounts, or using the group as a marketing funnel.",
            "• 🚫 *No Unrelated Group Links:* Third-party WhatsApp or Telegram links, speculative promotions, political/religious debates are deleted on sight.",
            "• 🚫 *No Unsolicited Private DMs:* Cold pitching or messaging members privately without prior public permission in the group is strictly forbidden.",
            "• 🚫 *No Multi-Level Marketing or Crypto Speculation:* Zero tolerance for fraudulent or speculative schemes.",
            "",
            "⚖️ *3-Stage Moderation Protocol:*",
            "1️⃣ *Stage 1:* Formal warning from moderators and deletion of offending material.",
            "2️⃣ *Stage 2:* 30-day suspension of member portal access and event pass revocation.",
            "3️⃣ *Stage 3:* Permanent cancellation of CSC Digital ID Card and irreversible ecosystem ban.",
            "",
            `🔗 Read Complete Community Guidelines: ${guidelinesUrl}`,
            "",
            CSC_WHATSAPP_FOOTER,
          ].join("\n");

    await sendReplySafely(cleanPhone, replyText);
    return { handled: true, replyText, command: "GUIDELINES" };
  }

  // 11b. Natural-language booking ("I want to register for the women's event", "ticket venum").
  if (detectBookingIntent(trimmed)) {
    const replyText = await handleWhatsAppBooking(cleanPhone, "BOOK", {
      lang: lang === "tanglish" ? "tanglish" : "en",
      naturalText: trimmed,
    });
    await sendReplySafely(cleanPhone, replyText);
    return { handled: true, replyText, command: "BOOK" };
  }

  // 12. Everything else is a question: Logic Super Intelligence answers it, with built-in answers as the backup.
  const finalReply = formatForWhatsApp(await answerWithCommunityAI(cleanPhone, trimmed));
  await sendReplySafely(cleanPhone, finalReply);
  return { handled: true, replyText: finalReply, command: "AI_REPLY" };
}

/** One message with a short greeting (when the person said hello) and what they can send. */
function buildMenuText(lang: SupportedLanguage, greet: boolean): string {
  const tanglish = lang === "tanglish";
  return [
    ...(greet
      ? [
          tanglish
            ? "👋 *Vanakkam! Coimbatore Startup Community-ku varaverkirom.*"
            : "👋 *Welcome to Coimbatore Startup Community!*",
          tanglish ? "Unga question-a type pannunga, illa keela irundhu select pannunga:" : "Type your question, or choose from the list:",
        ]
      : [tanglish ? "📋 *CSC Circle Menu*" : "📋 *CSC Circle Menu*", tanglish ? "Number illa word-a reply pannunga:" : "Reply with a number or a word:"]),
    "",
    ...featuredEventInvite(tanglish ? "tanglish" : "en"),
    `*1* · 📅 ${tanglish ? "Adutha events" : "Upcoming events"}`,
    `*2* · 🪪 ${tanglish ? "Membership card & event pass" : "Membership card and event pass"}`,
    `*3* · 🤝 ${tanglish ? "Co-founder thedunga" : "Find a co-founder"}`,
    `*4* · 💡 ${tanglish ? "Meetup topic suggest pannunga" : "Suggest a meetup topic"}`,
    `*5* · 👥 ${tanglish ? "WhatsApp group-la join pannunga" : "Join the WhatsApp group"}`,
    `*6* · 📞 ${tanglish ? "Organiser kooda pesunga" : "Talk to an organiser"}`,
    `*7* · 📜 ${tanglish ? "Group rules" : "Community guidelines"}`,
    `*BOOK* · 🎟️ ${tanglish ? "Event ticket book pannunga" : "Book an event ticket"}`,
    `*LOGIN* · 🔐 ${tanglish ? "Website login code" : "Get your website sign-in code"}`,
    "",
    CSC_WHATSAPP_FOOTER,
  ].join("\n");
}

/** The signature belongs under the menu and official notices. Under every answer it would only be noise. */
function withoutFooter(text: string): string {
  return text.endsWith(CSC_WHATSAPP_FOOTER) ? text.slice(0, -CSC_WHATSAPP_FOOTER.length).trimEnd() : text;
}

async function sendReplySafely(phone: string, text: string): Promise<void> {
  const cleanPhone = whatsAppAddress(phone);
  const isMenuText = /^(👋|📋 \*CSC Circle Menu)/u.test(text);
  const formattedText = formatForWhatsApp(isMenuText ? text : withoutFooter(text));
  const res = await sendWhatsAppTextMessage({ recipientPhone: cleanPhone, text: formattedText });
  if (!res.success) console.error(`[whatsapp-agent] a reply was not sent: ${res.code ?? "unknown"}`);
  try {
    await createAdminClient().from("whatsapp_message_outbox").insert({
      contact_id: "00000000-0000-0000-0000-000000000000",
      recipient_phone: cleanPhone,
      recipient_chat_id: `${cleanPhone}@c.us`,
      message_type: "inbound_ai_reply",
      message_payload: { text: formattedText },
      // "Accepted" means Meta took the message. Its delivery update then changes this to delivered or failed.
      status: res.success ? "accepted_by_gateway" : "failed",
      openwa_message_id: res.messageId ?? null,
      sent_at: res.success ? new Date().toISOString() : null,
      last_error_message: res.success ? null : (res.message ?? "Not sent"),
      idempotency_key: `reply-${cleanPhone}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    });
  } catch (error) {
    console.error("[whatsapp-agent] a reply could not be logged:", error instanceof Error ? error.message : "unknown error");
  }
}

async function answerWithCommunityAI(phone: string, userPrompt: string): Promise<string> {
  // Event questions are answered from confirmed facts first, so date, price and venue are never improvised.
  const eventAnswer = answerFeaturedEventQuestion(userPrompt, detectLanguage(userPrompt));
  if (eventAnswer) return withoutFooter(eventAnswer);

  const aboutPartner = partnerReply(userPrompt, detectLanguage(userPrompt) === "tanglish");
  if (aboutPartner) return aboutPartner;

  const logicAnswer = await askLogic(phone, userPrompt);
  if (logicAnswer) return logicAnswer;

  // Backup: fixed answers, used when the Logic API is not reachable.
  const lower = userPrompt.toLowerCase();
  const trimmed = userPrompt.trim();
  const lang = detectLanguage(userPrompt);

  const hasGuidelineIntent = /(guideline|rule|conduct|etiquette|allowed|prohibited|spam|dm|ban|strike|விதிகள்|வழிகாட்டுதல்)/i.test(lower);
  const hasCommunityIntent = /(about (the |our |your )?community|what is (csc|circle)|tell me about (csc|the community|circle)|know about (your |the )?community|ecosystem|mission|tagline|purpose|கம்யூனிட்டி பற்றி|சமூகம்)/i.test(lower);

  // Intent A: Combined Request (Community Overview AND WhatsApp Group Guidelines)
  if (hasGuidelineIntent && hasCommunityIntent) {

    if (lang === "tanglish") {
      return [
        "👋 *Welcome to Coimbatore Startup Community (CSC Circle)!* ✨",
        "",
        "🌟 *About CSC Circle:*",
        "Coimbatore Startup Community (CSC Circle) is Coimbatore's premier founder-first startup ecosystem powered by *Logic Intelligence Technologies (LIT)*. Namma mission founders, builders, developers, and investors-ah connect panni startup execution-ah accelerate panradhu.",
        "• *Tagline:* _Connect • Build • Grow_",
        "• *Membership:* 100% Free with 5-minute automated approval.",
        "",
        "📜 *WhatsApp Group Guidelines (Strictly Enforced):*",
        "1. *Allowed & Encouraged:* Member intros, startup showcases, peer feedback, tech discussions & verified grants (TANSEED, SISFS).",
        "2. *Strictly Prohibited:* Direct commercial sales flyers, unrelated group links, MLM/crypto schemes & cold DMs without prior public consent.",
        "3. *3-Stage Moderation:* Warning & post deletion ➡️ 30-day suspension ➡️ Permanent Digital ID revocation & ecosystem ban.",
        "",
        "🌐 *Official Links:*",
        "• Website: https://csc.logicintelligencetechnologies.in",
        "• Join Official WhatsApp Group: https://chat.whatsapp.com/HGWEu9dm7Jc6C3sH7V1PTB",
        "• Complete Guidelines: https://csc.logicintelligencetechnologies.in/community-guidelines",
      ].join("\n");
    }

    return [
      "👋 *Welcome to Coimbatore Startup Community (CSC Circle)!* ✨",
      "",
      "🌟 *About Our Community:*",
      "Coimbatore Startup Community (CSC Circle) is Coimbatore and Western Tamil Nadu's premier founder-centric startup ecosystem, powered by *Logic Intelligence Technologies (LIT)*. We connect early-stage builders, technical operators, and seasoned mentors with institutional capital and grant programs.",
      "• *Motto:* _Connect • Build • Grow_",
      "• *Membership:* 100% Free with automated 5-minute approval.",
      "",
      "📜 *Official WhatsApp Group Guidelines:*",
      "1. *Allowed & Encouraged:* Member introductions, startup problem showcases, peer UI/UX feedback, and verified ecosystem opportunities & grants (TANSEED, SISFS).",
      "2. *Strictly Prohibited:* Direct sales pitches, promotional flyers, unrelated WhatsApp/Telegram links, speculative schemes, and unsolicited private cold DMs.",
      "3. *3-Stage Moderation Protocol:* Warning & deletion ➡️ 30-day suspension & pass revocation ➡️ Permanent Digital ID cancellation & ecosystem ban.",
      "",
      "🌐 *Official Links:*",
      "• Portal: https://csc.logicintelligencetechnologies.in",
      "• Official WhatsApp Community: https://chat.whatsapp.com/HGWEu9dm7Jc6C3sH7V1PTB",
      "• Detailed Guidelines: https://csc.logicintelligencetechnologies.in/community-guidelines",
    ].join("\n");
  }

  // Intent B: Community Guidelines / Group Rules Alone
  if (hasGuidelineIntent) {

    if (lang === "tanglish") {
      return [
        "📜 *CSC Circle — Official WhatsApp Group Guidelines*",
        "✨ *High Signal • Zero Noise*",
        "",
        "✅ *Allowed & Encouraged:*",
        "• Member introductions (Name, Startup, Problem Statement).",
        "• Product showcases & asking for UI/UX or architecture feedback.",
        "• Genuine ecosystem events, hackathons & grant updates (TANSEED, SISFS).",
        "",
        "❌ *Strictly Prohibited:*",
        "• 🚫 Direct commercial advertising, retail sales, discount flyers.",
        "• 🚫 Third-party WhatsApp/Telegram links or speculative crypto promos.",
        "• 🚫 Unsolicited private DMs to members without prior group consent.",
        "• 🚫 Forwarded spam, political, or religious debates.",
        "",
        "⚖️ *Moderation:* Strike 1 (Warning) ➡️ Strike 2 (30-day suspension) ➡️ Strike 3 (Permanent Ban & ID cancellation).",
        "",
        "🔗 Detailed Guidelines: https://csc.logicintelligencetechnologies.in/community-guidelines",
      ].join("\n");
    }

    return [
      "📜 *CSC Circle — Official WhatsApp Group Guidelines*",
      "✨ *High Signal • Zero Noise*",
      "",
      "✅ *Allowed & Encouraged:*",
      "• *Introductions:* Name, startup stage, problem statement, and collaboration needs.",
      "• *Showcases:* Product updates, traction, and peer feedback requests.",
      "• *Opportunities:* Verified events, hackathons, and grant announcements (TANSEED, SISFS).",
      "",
      "❌ *Strictly Prohibited:*",
      "• 🚫 Direct sales pitches, promotional flyers, or commercial advertising.",
      "• 🚫 Unrelated third-party group links (WhatsApp/Telegram).",
      "• 🚫 Unsolicited cold private DMs to group members without consent.",
      "• 🚫 Multi-level marketing (MLM), crypto speculation, or forwarded noise.",
      "",
      "⚖️ *3-Stage Moderation:* Formal Warning ➡️ 30-Day Suspension ➡️ Permanent Digital ID Revocation & Ban.",
      "",
      "🔗 Complete Guidelines: https://csc.logicintelligencetechnologies.in/community-guidelines",
    ].join("\n");
  }

  // Intent C: Community Overview Alone
  if (hasCommunityIntent) {

    if (lang === "tanglish") {
      return [
        "🌟 *Coimbatore Startup Community (CSC Circle)* ✨",
        "",
        "📌 *Tagline:* *“Connect • Build • Grow”*",
        "",
        "🎯 *What We Do:*",
        "CSC Circle is Coimbatore's premier startup network powered by *Logic Intelligence Technologies*. We connect local founders, developers, innovators, and angel investors to eliminate founder isolation and build resilient businesses.",
        "",
        "🚀 *Platform Highlights:*",
        "• Offline Meetups: https://csc.logicintelligencetechnologies.in/events",
        "• Founder Directory: https://csc.logicintelligencetechnologies.in/directory",
        "• Free Membership: https://csc.logicintelligencetechnologies.in/membership (5 mins approval)",
        "• Official WhatsApp Community: https://chat.whatsapp.com/HGWEu9dm7Jc6C3sH7V1PTB",
      ].join("\n");
    }

    return [
      "🌟 *Coimbatore Startup Community (CSC Circle)* ✨",
      "",
      "📌 *Motto:* *“Connect • Build • Grow”*",
      "",
      "🎯 *About Us:*",
      "Coimbatore Startup Community (CSC Circle) is an independent, founder-centric platform dedicated to catalyzing high-impact entrepreneurship across Coimbatore and Western Tamil Nadu, powered by *Logic Intelligence Technologies*.",
      "",
      "🚀 *Platform Capabilities:*",
      "• *Offline Events & Pitch Arenas:* https://csc.logicintelligencetechnologies.in/events",
      "• *Verified Founder Directory:* https://csc.logicintelligencetechnologies.in/directory",
      "• *Digital Membership Pass:* https://csc.logicintelligencetechnologies.in/membership (Auto-approved within 5 minutes)",
      "• *Official WhatsApp Community:* https://chat.whatsapp.com/HGWEu9dm7Jc6C3sH7V1PTB",
    ].join("\n");
  }

  // Intent D: 5 Official WhatsApp Ecosystem Groups & Bios
  if (/(5 groups|five groups|whatsapp groups|ecosystem bios|group bios|mindsprint|announcements|business network|opportunities channel)/i.test(lower)) {
    return [
      "📢 *CSC 5 Official WhatsApp Ecosystem Groups*",
      "",
      "1️⃣ *CSC Announcements* — Official broadcast channel, zero-noise, admin-only. Major summits, partnerships (Startup TN/Startup India), and policy alerts.",
      "2️⃣ *CSC Circle* — Main community hub for peer founder discussions, product showcases, UI/UX critiques, and collaboration.",
      "3️⃣ *CSC Mindsprint* — Daily engineering sprints (Monday Logic), product teardowns, Build-in-Public sprints, and hackathons.",
      "4️⃣ *CSC Business Network* — B2B procurement, corporate pilots, connecting legacy industrial manufacturing with startups & angel syndicates.",
      "5️⃣ *CSC Opportunities* — Non-dilutive capital radar: TANSEED (up to ₹15L), SISFS (up to ₹50L), BIRAC, and top accelerator cohorts.",
      "",
      "👉 *Join Official Leadership & Community Hub:* https://chat.whatsapp.com/HGWEu9dm7Jc6C3sH7V1PTB",
    ].join("\n");
  }

  // Intent E: Leadership Team Queries
  const isFounderQuery =
    /^(who is the founder|who are the founders|who started csc|who started|who founded|founder\?|co-founder\?)/i.test(trimmed) ||
    /^(founder|co-founder|founders|co-founders|leadership)$/i.test(trimmed) ||
    /(who (is|are) (the )?(founder|co-founder|founders)|who started (csc|coimbatore startup))/i.test(lower) ||
    /நிறுவனர் யார்|யார் நிறுவனர்|நிறுவனர்|founder yaaru|founder yaaru-nu/i.test(trimmed);

  if (/(who (is|are) (the )?)?(cto|head of tech|tech lead)\b|vikash/i.test(lower)) {
    return lang === "tanglish"
      ? "CSC Circle-yoda CTO & Head of Tech *Vikash Saravanan* (Founder & CEO, Logic Intelligence Technologies - LIT). Digital platform architecture and member verification-ah ivar than manage pannuvaar."
      : "*Vikash Saravanan* is the Chief Technology Officer (CTO) & Head of Tech for Coimbatore Startup Community (CSC Circle) and Founder & CEO of Logic Intelligence Technologies (LIT). He oversees digital platform architecture, software development, and member ID approvals.";
  }

  if (/(who (is|are) (the )?)?(ceo|chief executive)\b|mirra/i.test(lower)) {
    return lang === "tanglish"
      ? "CSC Circle-yoda CEO *Mirra Mahendran* aavarga (PSG Institute of Advanced Studies). Day-to-day operations and structured execution-ah ivar than lead pannuvaanga."
      : "*Mirra Mahendran* is the Chief Executive Officer (CEO) of Coimbatore Startup Community (CSC Circle). Pursuing International Business at PSG IAS, she drives day-to-day operations and execution.";
  }

  if (isFounderQuery) {
    return lang === "tanglish"
      ? "Coimbatore Startup Community-ah start pannadhu *K. N. Reyash* (Founder, Belvoria) and *E. R. Sharan* (Co-Founder, Founder of CECIL Groups). Technical Partner: Logic Intelligence Technologies (LIT)."
      : "Coimbatore Startup Community was founded by *K. N. Reyash* (Founder, Belvoria) and *E. R. Sharan* (Co-Founder, Founder of CECIL Groups). Technical Partner: Logic Intelligence Technologies (LIT).";
  }

  if (/(who (is|are) (the )?)?(cco|community officer|community lead)\b|swathi/i.test(lower)) {
    return lang === "tanglish"
      ? "CSC Circle-yoda Chief Community Officer (CCO) *Swathi* aavarga. Member coordination and community engagement-ah ivar than manage pannuvaanga."
      : "*Swathi* is the Chief Community Officer (CCO) of Coimbatore Startup Community (CSC Circle), spearheading member coordination and community engagement.";
  }

  if (/(who (is|are) (the )?)?(coo|operating officer|operations lead)\b|kishore/i.test(lower)) {
    return lang === "tanglish"
      ? "CSC Circle-yoda Chief Operating Officer (COO) *Kishore C* (Founder, APARÈ Clothing). Event planning and on-ground logistics-ah ivar than lead pannuvaar."
      : "*Kishore C* is the Chief Operating Officer (COO) of Coimbatore Startup Community (CSC Circle) and Founder of APARÈ Clothing, leading on-ground logistics and event planning.";
  }

  if (/(who (is|are) (the )?)?(cbo|brand officer|brand lead|branding)\b|jaibharath|jai bharath/i.test(lower)) {
    return lang === "tanglish"
      ? "CSC Circle-yoda Chief Brand Officer (CBO) *Jaibharath V* (Founder, Flickkora Agency). Brand strategy and media production-ah ivar than manage pannuvaar."
      : "*Jaibharath V* is the Chief Brand Officer (CBO) of Coimbatore Startup Community (CSC Circle) and Founder of Flickkora Agency, leading brand strategy and creative media.";
  }

  if (/(leadership team|core team|organizers|who runs csc|board members)/i.test(lower)) {
    return [
      "👑 *CSC Circle Core Leadership Desk*",
      "",
      "• *Founder:* K. N. Reyash (Founder, Belvoria)",
      "• *Co-Founder:* E. R. Sharan (Founder, CECIL Groups)",
      "• *CEO:* Mirra Mahendran (PSG IAS)",
      "• *CTO:* Vikash Saravanan (Founder & CEO, Logic Intelligence Technologies)",
      "• *CCO:* Swathi (Community Engagement & Member Support)",
      "• *COO:* Kishore C. (Founder, APARÈ Clothing)",
      "• *CBO:* Jaibharath V. (Founder, Flickkora Agency)",
      "",
      "Technical Infrastructure Partner: *Logic Intelligence Technologies (LIT)*",
    ].join("\n");
  }

  // Intent F: Membership Inquiries
  if (/membership|free|join|cost|fees|fee/i.test(lower)) {
    return lang === "tanglish"
      ? "CSC Circle membership 100% free! 5 mins-la automated approval kedaikum. Join panna: https://csc.logicintelligencetechnologies.in/membership"
      : "Membership in CSC Circle is 100% free with automated 5-minute approval! Join here: https://csc.logicintelligencetechnologies.in/membership";
  }

  // Intent G: Event Inquiries
  if (/event|meetup|masterclass|pitch/i.test(lower)) {
    return lang === "tanglish"
      ? "Kovaiyin adutha offline founder meetup & masterclass details therinjuka: https://csc.logicintelligencetechnologies.in/events illa */events* send pannunga."
      : "Explore upcoming offline founder meetups and masterclasses in Coimbatore at: https://csc.logicintelligencetechnologies.in/events or reply */events*.";
  }

  // Intent H: Digital ID Card / Passes (Strictly NO "pump set")
  if (/pass|ticket|card|digital id|membership card|qr/i.test(lower)) {
    return lang === "tanglish"
      ? "Unga Coimbatore Startup Community Digital ID Card & event QR gate pass eduka: https://csc.logicintelligencetechnologies.in/profile/id-card illa */pass* send pannunga."
      : "Access your official Coimbatore Startup Community Membership ID Card & dynamic event QR gate pass at: https://csc.logicintelligencetechnologies.in/profile/id-card or reply */pass*.";
  }

  // Intent I: Opportunities & Grants (TANSEED, SISFS)
  if (/opportunity|opportunities|grant|funding|tanseed|sisfs|investor/i.test(lower)) {
    return [
      "💰 *CSC Funding & Opportunities Radar*",
      "",
      "Explore non-dilutive government seed grants, investor pitch calls, and startup accelerators:",
      "• *TANSEED (Startup TN):* Up to ₹15 Lakhs equity-free grant.",
      "• *SISFS (Startup India):* Up to ₹50 Lakhs seed funding via incubators.",
      "• *Live Opportunities Feed:* https://csc.logicintelligencetechnologies.in/opportunities",
      "• *Founder Pitch & Grant Templates:* https://csc.logicintelligencetechnologies.in/resources",
    ].join("\n");
  }

  // Nothing matched
  if (lang === "tanglish") {
    return "Vanakkam! Coimbatore Startup Community-ku varaverkirom. Instant navigation-ku */menu* illa commands list-ku */help* send pannunga.";
  }
  return "Welcome to Coimbatore Startup Community (CSC Circle)! Reply */menu* for our quick options or */help* for all slash commands.";
}
