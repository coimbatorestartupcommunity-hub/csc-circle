import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { CSC_WHATSAPP_FOOTER, CSC_WHATSAPP_FOOTER_PARTNER } from "@/lib/whatsapp/footer";
import { dispatchTeamWhatsAppAlert } from "@/lib/services/team-alerts";
import { sendWhatsAppTextMessage } from "@/lib/services/whatsapp-gateway";
import { formatForWhatsApp } from "@/lib/notifications/whatsapp-outbox";
import { handleWhatsAppBooking } from "@/lib/services/whatsapp-booking";
import { detectBookingIntent } from "@/lib/services/whatsapp-booking-intent";
import { detectEnquiry, ENQUIRIES, enquiryReply, hasDetails, type EnquiryKind } from "@/lib/services/whatsapp-enquiry";
import { answerFeaturedEventQuestion, featuredEventHighlight, featuredEventInvite } from "@/lib/services/featured-event";
import { partnerReply } from "@/lib/services/partner-reply";
import { rateLimit } from "@/lib/rate-limit";
import { isWhatsAppUserId, whatsAppAddress } from "@/lib/whatsapp/meta-webhook";
import { askLogic, upcomingEvents } from "@/lib/services/whatsapp-ai";
import { LOGIN_COMMAND, handleWhatsAppLoginRequest } from "@/lib/services/whatsapp-login-code";
import { findMemberCard, formatMemberCardReply } from "@/lib/services/whatsapp-member-card";
import { latestPastEvent } from "@/lib/services/whatsapp-live-content";
import { findEventPassForPhone, formatEventPassReply } from "@/lib/services/whatsapp-event-pass";
import { hasOpenSupportRequest, saveSupportMessage, supportSender } from "@/lib/services/support-requests";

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
    /\b(vanakkam|epdi|eppadi|irukinga|irukenga|irukku|iruku|irukka|iruka|edhavadhu|venuma|mudiyuma|pannanum|yaaru|adutha|unga|enakku|yenna|enna|ethu|edhu|solunga|solla|pannunga|panna|pannalam|vanga|vaanga|nanba|nanbare|macha|machan|bro|seri|sari|thala|theriyuma|theriyum|illai|illa|ila|eppo|enga|engalukku|ungalukku|namma|nalla|nallaa|super-a|semma|pathu|pathi|paathu|kudunga|kudukanum|varum|varuma|aachu|aagum|aaguma|pesanum|pesalaam|puriyala|puriyudhu|venum|vendaam|kooda|mattum|aarambikalam|epdiyavadhu|kekkura|kekren|thambi|akka|anna)\b/i;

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
  "view upcoming events": "events",
  "get my membership card": "card",
  "contact csc support": "support",
  "partner with csc": "partner",
  // Earlier wording, still shown in chats opened before the change.
  "upcoming events": "events",
  "book an event ticket": "book",
  "get my event pass": "pass",
  "talk to support": "support",
};

/** Other ways people write the commands, including the plurals. */
const COMMAND_ALIASES: Record<string, string> = {
  "upcoming event": "events", "next event": "events", "all events": "events", "event list": "events",
  books: "book", booking: "book", bookings: "book", "book now": "book", "book ticket": "book", "book tickets": "book", "book a ticket": "book",
  passes: "pass", tickets: "pass", "my passes": "pass", "my ticket": "pass", "my tickets": "pass", "event pass": "pass", "entry pass": "pass", "qr code": "pass", qr: "pass",
  cards: "card", membership: "card", "member card": "card", "my membership card": "card", "id card": "card", "digital id": "card", "digital id card": "card", "my id": "card", "my id card": "card",
  "log-in": "login", logins: "login", "sign-in": "login",
  supports: "support", "help desk": "support", "contact support": "support", "contact us": "support", "csc support": "support",
};

/** A short question about the next event, in English, Tanglish or Tamil: the live event list answers it exactly. */
function asksForNextEvent(key: string): boolean {
  if (key.split(" ").length > 7 || /book|ticket|register|price|fee|cost|venue|speaker|highlight|cancel|refund|pass|collab|organi|host/.test(key)) return false;
  return /\b(next|upcoming|adutha|pudhu)\b.*\b(event|events|meetup|meetups)\b/.test(key) || /(அடுத்த|புதிய).*(நிகழ்வு|நிகழ்ச்சி|ஈவென்ட்)/u.test(key);
}

function resolveCommand(text: string): string {
  const key = text.toLowerCase().replace(/[.!?\s]+$/, "").replace(/\s+/g, " ");
  const known = ICE_BREAKER_COMMANDS[key] ?? COMMAND_ALIASES[key];
  if (!known && asksForNextEvent(key)) return "events";
  // "books 2" and "bookings 2" mean "book 2".
  return known ?? text.replace(/^(books|bookings?)(?=\s+\d)/i, "book");
}

const HOUR_MS = 3_600_000;
const SUPPORT_PAGE = "https://csc.logicintelligencetechnologies.in/admin/whatsapp-agent";

/**
 * Tells whether the person's next message belongs to their support request.
 * "details": we asked within the last hour what they need. "conversation": an organiser answered them in the last 24 hours
 * and the request is still open.
 */
async function supportChat(phone: string): Promise<"details" | "conversation" | null> {
  try {
    const { data, error } = await createAdminClient()
      .from("whatsapp_message_outbox")
      .select("message_type, status, created_at")
      .eq("recipient_phone", phone)
      .in("message_type", ["inbound_ai_reply", "support_prompt", "support_confirmation", "support_reply"])
      .gte("created_at", new Date(Date.now() - 24 * HOUR_MS).toISOString())
      .order("created_at", { ascending: false })
      .limit(10);
    if (error || !data?.length) return null;
    if (data[0].message_type === "support_prompt") return Date.now() - Date.parse(data[0].created_at) < HOUR_MS ? "details" : null;
    const last = data.find((m) => m.message_type !== "support_confirmation");
    const answered = last?.message_type === "support_reply" && (last.status === "accepted_by_gateway" || last.status === "delivered");
    return answered && (await hasOpenSupportRequest(phone)) ? "conversation" : null;
  } catch {
    return null;
  }
}

/** Saves the message in the person's support request, alerts the organisers and confirms it. Says so when neither worked. */
async function passToOrganisers(phone: string, text: string, chat: "details" | "conversation", tanglish: boolean): Promise<InboundRouterResult> {
  const saved = await saveSupportMessage(phone, text);
  // Every message is saved. Only the alerts to the organisers' phones are limited.
  const alert = rateLimit(`whatsapp:support-details:${phone}`, 5, HOUR_MS).allowed
    ? await dispatchTeamWhatsAppAlert({
        type: "support_escalated",
        title: chat === "details" ? "Support Request Details" : "New Message in a Support Request",
        fields: { "Sender": supportSender(phone), "Message": text.slice(0, 700) },
        actionUrl: SUPPORT_PAGE,
      }).catch(() => ({ success: false }))
    : { success: false };
  const passedOn = saved || alert.success;
  const next = chat === "details"
    ? tanglish ? "Avanga seekiram unga kooda pesuvaanga. Innum details sollanumna, */support* nu thirumba anuppunga." : "They will get back to you as soon as they can. To add more details, send */support* again."
    : tanglish ? "Avanga inga unga kooda pesuvaanga." : "They will answer you here.";
  const replyText = passedOn
    ? [tanglish ? "✅ *Unga message-a namma organising team-ku anuppittom*" : "✅ *Your message has been sent to our organising team*", "", next].join("\n")
    : supportFailure(tanglish);
  await sendReplySafely(phone, replyText, passedOn ? "support_confirmation" : undefined);
  return { handled: true, replyText, command: passedOn ? "SUPPORT_DETAILS" : "SUPPORT_FAILED" };
}

/** Saves an enquiry for the organisers, alerts them, and asks the person for the details that are missing. */
async function passEnquiry(phone: string, text: string, kind: EnquiryKind, tanglish: boolean): Promise<InboundRouterResult> {
  const { title } = ENQUIRIES[kind];
  const detailed = hasDetails(text);
  const saved = await saveSupportMessage(phone, `${title}: ${text}`);
  const alert = rateLimit(`whatsapp:enquiry:${phone}`, 3, HOUR_MS).allowed
    ? await dispatchTeamWhatsAppAlert({
        type: "collaboration_proposed",
        title: `${title} on WhatsApp`,
        fields: { "Sender": supportSender(phone), "Message": text.slice(0, 700) },
        actionUrl: SUPPORT_PAGE,
      }).catch(() => ({ success: false }))
    : { success: false };
  const passedOn = saved || alert.success;
  const replyText = passedOn ? enquiryReply(kind, detailed, tanglish) : supportFailure(tanglish);
  // After "support_prompt" the next message of this person is added to the same request.
  await sendReplySafely(phone, replyText, passedOn ? (detailed ? "support_confirmation" : "support_prompt") : undefined);
  return { handled: true, replyText, command: passedOn ? `ENQUIRY_${kind.toUpperCase()}` : "SUPPORT_FAILED" };
}

/** Shown when a request reached neither the admin pages nor an administrator's phone. */
function supportFailure(tanglish: boolean): string {
  return [
    tanglish ? "⚠️ *Unga message-a ippo anuppa mudiyala*" : "⚠️ *We could not pass on your message just now*",
    "",
    `${tanglish ? "Email pannunga" : "Please email us"}: coimbatorestartupcommunity@gmail.com`,
  ].join("\n");
}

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
  const senderLabel = supportSender(cleanPhone);
  const trimmed = (input.text || "").trim();
  // Strip optional leading slash or hash (e.g. /menu -> menu, /events -> events, #events -> events)
  const cmdRaw = trimmed.replace(/^[/#!]\s*/, "").trim();
  // The four WhatsApp ice-breaker buttons send these exact phrases; map them to the commands they stand for.
  const cmd = resolveCommand(cmdRaw);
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

  if (isGreeting) {
    // A "hello" in a support chat must not end it.
    const chat = await supportChat(cleanPhone);
    if (chat === "conversation") return passToOrganisers(cleanPhone, trimmed, chat, lang === "tanglish");
    if (chat === "details") {
      const replyText = lang === "tanglish"
        ? "✍️ Unga *peyar* and *enna help venum* nu inga type pannunga. Namma *organising team*-ku anuppurom."
        : "✍️ Please type your *name* and *what you need help with*. We will pass it to our *organising team*.";
      await sendReplySafely(cleanPhone, replyText, "support_prompt");
      return { handled: true, replyText, command: "SUPPORT" };
    }
  }

  if (isGreeting || isMenu) {
    const replyText = buildMenuText(lang, isGreeting);
    await sendReplySafely(cleanPhone, replyText);
    return { handled: true, replyText, command: isGreeting ? "WELCOME_GREETING_AND_MENU" : "MENU" };
  }

  // 3. Official Slash Commands & Help Menu
  if (/^(help|commands|cmd|\?)$/i.test(cmd)) {
    const tanglish = lang === "tanglish";
    const replyText = [
      tanglish ? "📋 *Naan epdi help pannalam*" : "📋 *How I can help*",
      "",
      `📅 */events* · ${tanglish ? "Adutha events" : "Upcoming events"}`,
      `🎟️ */book* · ${tanglish ? "Event ticket book pannunga" : "Book an event ticket"}`,
      `✅ */pass* · ${tanglish ? "Unga event pass & QR" : "Your event pass and QR code"}`,
      `🪪 */card* · ${tanglish ? "Unga membership card" : "Your digital membership card"}`,
      `🔐 */login* · ${tanglish ? "Website login code" : "Your website login code"}`,
      `📞 */support* · ${tanglish ? "Organising team kooda pesunga" : "Contact the organising team"}`,
      `🏢 */partner* · ${tanglish ? "Partnership, sponsor, promotion" : "Partnership, sponsorship or promotion"}`,
      "",
      tanglish ? "Illa unga question-a type pannunga." : "Or simply type your question.",
    ].join("\n");

    await sendReplySafely(cleanPhone, replyText);
    return { handled: true, replyText, command: "HELP" };
  }

  // 3b. Digital membership card
  if (/^(card|membership card|my card|id|id-card)$/i.test(cmd)) {
    const replyText = formatMemberCardReply(await findMemberCard(cleanPhone), lang === "tanglish");
    await sendReplySafely(cleanPhone, replyText);
    return { handled: true, replyText, command: "CARD" };
  }

  // 4. Digital Gate Pass & Membership Card Lookup
  if (/^(pass|ticket|my pass|get my pass|my event pass|2)$/i.test(cmd)) {
    // An attendee asking for "pass" first gets their upcoming event pass (QR), found by this WhatsApp number.
    const eventPass = await findEventPassForPhone(cleanPhone);
    if (eventPass === "unreadable") {
      const retry = lang === "tanglish"
        ? "⚠️ *Unga pass-a ippo load panna mudiyala.* Oru nimisham kazhichu */pass* nu marupadiyum anuppunga. Unga email-layum pass irukkum."
        : "⚠️ *We could not load your pass just now.* Please send */pass* again in a minute. Your pass is also in your confirmation email.";
      await sendReplySafely(cleanPhone, retry);
      return { handled: true, replyText: retry, command: "PASS" };
    }
    if (eventPass) {
      const passReply = formatEventPassReply(eventPass, lang === "tanglish");
      await sendReplySafely(cleanPhone, passReply);
      return { handled: true, replyText: passReply, command: "EVENT_PASS" };
    }
    const tanglish = lang === "tanglish";
    const hidden = isWhatsAppUserId(cleanPhone);
    const replyText = [
      hidden
        ? "🎟️ *Your Event Pass*"
        : tanglish
          ? "🎟️ *Indha number-ku upcoming event pass edhuvum illa*"
          : "🎟️ *No upcoming event pass found for this number*",
      "",
      ...(hidden ? [tanglish ? "WhatsApp unga phone number-a maraikkudhu, athanala inga unga pass-a theda mudiyala." : "WhatsApp hides your phone number, so we cannot look up your pass here.", ""] : []),
      `• ${tanglish ? "*Member-a?* Unga ella passes-um inga irukku:" : "*Members:* all your event passes are here:"}`,
      "https://csc.logicintelligencetechnologies.in/profile/events",
      `• ${tanglish ? "*Booking confirm aachaa?* Pass unga *email*-kum vandhirukkum. Spam folder-aiyum paarunga." : "*Booked already?* Your pass was also sent to your *email*. Please check the spam folder too."}`,
      `• ${tanglish ? "*Innum kedaikala?* */support* nu anuppunga." : "*Still missing?* Send */support* and we will help."}`,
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
    const none = Boolean(events && !events.length && !featured.length);
    const recent = none ? await latestPastEvent() : null;
    const bookable = events ? events.some((e) => e.open) : featured.length > 0;
    const replyText = [
      "📅 *Upcoming CSC Events*",
      "",
      ...(list.length ? list : featured),
      ...(none
        ? [
            tanglish ? "Ippo *pudhu event edhuvum* announce pannala." : "*No new event* has been announced yet.",
            ...(recent ? ["", tanglish ? `*Kadaisi event:* ${recent.title}` : `*Our latest event:* ${recent.title}`, recent.url] : []),
            "",
            tanglish ? "Pudhu events inga varum:" : "New events are announced here:",
          ]
        : [tanglish ? "Ella events-um inga paarkalam:" : "See all events:"]),
      eventsLink,
      ...(bookable ? ["", tanglish ? "Ticket book panna */book* nu anuppunga." : "Send */book* to book your ticket."] : []),
    ].join("\n");

    await sendReplySafely(cleanPhone, replyText);
    return { handled: true, replyText, command: "EVENTS" };
  }

  // 5b. WhatsApp-native booking: BOOK / REGISTER [n] [CONFIRM] -> secure payment link
  if (/^(book|register)(\s+\d.*)?$/i.test(cmd)) {
    const replyText = await handleWhatsAppBooking(cleanPhone, cmd, { lang: lang === "tanglish" ? "tanglish" : "en" });
    await sendReplySafely(cleanPhone, replyText);
    return { handled: true, replyText, command: "BOOK" };
  }

  // 6. Idea & Community Feedback Collector
  if (/^idea/i.test(cmd) || cmd === "4") {
    const ideaContent = cmd.replace(/^idea\s*/i, "").trim();

    if (!ideaContent || cmd === "4") {
      const replyText = [
        "💡 *Suggest a Topic or Speaker*",
        "",
        lang === "tanglish" ? "*IDEA* nu type panni, unga topic-a adhe message-la ezhudhunga." : "Type *IDEA* followed by your topic, in one message.",
        "",
        "*Example:* _IDEA Pricing workshop for SaaS founders_",
        "",
        lang === "tanglish" ? "Unga idea namma *organising team*-ku pogum." : "Your idea goes to our *organising team*.",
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

    const replyText = [
      lang === "tanglish" ? "💡 *Nandri! Unga idea kedachiduchu*" : "💡 *Thank you! We have received your idea*",
      "",
      `_${ideaContent.replace(/_/g, " ").slice(0, 600)}_`,
      "",
      `*Reference:* ${ideaRef}`,
      lang === "tanglish" ? "Adutha meetups plan pannumbodhu namma team idha paapaanga." : "Our team will consider it when planning the next meetups.",
    ].join("\n");

    await sendReplySafely(cleanPhone, replyText);
    return { handled: true, replyText, command: "IDEA_RECORDED" };
  }

  // 7. Community Group Link
  if (/^(community|group|whatsapp group|link|5)$/i.test(cmd)) {
    const replyText = [
      "👥 *Official CSC WhatsApp Group*",
      "",
      lang === "tanglish" ? "Coimbatore *founders*, *builders* & *students* kooda connect aagunga:" : "Meet *founders*, *builders* and *students* from Coimbatore:",
      "https://chat.whatsapp.com/HGWEu9dm7Jc6C3sH7V1PTB",
      "",
      lang === "tanglish" ? "Join pannadhum, oru chinna *introduction* share pannunga." : "Once you join, please share a short *introduction*.",
    ].join("\n");

    await sendReplySafely(cleanPhone, replyText);
    return { handled: true, replyText, command: "COMMUNITY" };
  }

  // 8. Founder Matchmaking
  if (/^match/i.test(cmd) || cmd === "3") {
    const domain = cmd.replace(/^match\s*/i, "").trim();

    if (!domain || cmd === "3") {
      const replyText = [
        "🤝 *Find a Co-Founder or Startup*",
        "",
        lang === "tanglish" ? "*MATCH* nu type panni, oru industry illa skill-a ezhudhunga." : "Type *MATCH* followed by an industry or a skill.",
        "",
        "*Examples:* _MATCH AI_, _MATCH SaaS_, _MATCH Agritech_",
      ].join("\n");

      await sendReplySafely(cleanPhone, replyText);
      return { handled: true, replyText, command: "MATCH_GUIDE" };
    }

    const directoryLink = `https://csc.logicintelligencetechnologies.in/directory?q=${encodeURIComponent(domain)}`;
    const replyText = [
      `🔍 *Member directory: ${domain.toUpperCase()}*`,
      "",
      lang === "tanglish" ? "Login panni, indha search-oda result-a paarunga:" : "Sign in to see the members and startups that match:",
      directoryLink,
      "",
      lang === "tanglish" ? "Oru *introduction* venuma? */support* nu anuppunga." : "Would you like an *introduction*? Send */support*.",
    ].join("\n");

    await sendReplySafely(cleanPhone, replyText);
    return { handled: true, replyText, command: "MATCH_SEARCH" };
  }

  // 9. Organizer / Human Support
  if (/^(support|human|admin|helpdesk|contact|6)$/i.test(cmd)) {
    const saved = await saveSupportMessage(cleanPhone);
    // One alert per person every 10 minutes, so repeated taps do not flood the organisers.
    let alerted = true;
    if (rateLimit(`whatsapp:support:${cleanPhone}`, 1, 10 * 60_000).allowed) {
      const alert = await dispatchTeamWhatsAppAlert({
        type: "support_escalated",
        title: "Support Requested on WhatsApp",
        fields: { "Sender": senderLabel },
        actionUrl: SUPPORT_PAGE,
      }).catch(() => ({ success: false }));
      alerted = alert.success;
    }
    if (!saved && !alerted) {
      const failed = supportFailure(lang === "tanglish");
      await sendReplySafely(cleanPhone, failed);
      return { handled: true, replyText: failed, command: "SUPPORT_FAILED" };
    }

    const replyText =
      lang === "tanglish"
        ? [
            "📞 *CSC Support*",
            "",
            "Unga request-a namma *organising team*-ku anuppittom.",
            "",
            "✍️ Unga *peyar* and *enna help venum* nu inga type pannunga.",
            "✉️ Illa email pannunga: coimbatorestartupcommunity@gmail.com",
            "",
            CSC_WHATSAPP_FOOTER,
          ].join("\n")
        : [
            "📞 *CSC Support*",
            "",
            "We have sent your request to our *organising team*.",
            "",
            "✍️ Please type your *name* and *what you need help with* here.",
            "✉️ Or email us: coimbatorestartupcommunity@gmail.com",
            "",
            CSC_WHATSAPP_FOOTER,
          ].join("\n");

    await sendReplySafely(cleanPhone, replyText, "support_prompt");
    return { handled: true, replyText, command: "SUPPORT" };
  }

  // 11. Official Community & WhatsApp Group Guidelines
  if (/^(guidelines|rules|code of conduct|group rules|community guidelines|7)$/i.test(cmd)) {
    const guidelinesUrl = "https://csc.logicintelligencetechnologies.in/community-guidelines";
    const replyText = guidelinesText(lang === "tanglish", guidelinesUrl);

    await sendReplySafely(cleanPhone, replyText);
    return { handled: true, replyText, command: "GUIDELINES" };
  }

  // 10. A partnership or a sponsorship, chosen from the menu
  if (/^(partner|partnership|sponsor|8)$/i.test(cmd)) return passEnquiry(cleanPhone, trimmed, lower === "sponsor" ? "sponsor" : "partner", lang === "tanglish");

  // 11a. What a person writes after "SUPPORT", or after an organiser's answer, goes to the organisers and not to the assistant.
  if (trimmed.length > 1) {
    const chat = await supportChat(cleanPhone);
    if (chat) return passToOrganisers(cleanPhone, trimmed, chat, lang === "tanglish");
  }

  // 11b. Partnerships, sponsors, promotions and other offers: the team decides, so the message goes to them at once.
  const enquiry = detectEnquiry(trimmed);
  if (enquiry) return passEnquiry(cleanPhone, trimmed, enquiry, lang === "tanglish");

  // 11c. Natural-language booking ("I want to register for the women's event", "ticket venum").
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

/** The group rules, the same as on the Community Guidelines page. */
function guidelinesText(tanglish: boolean, url = "https://csc.logicintelligencetechnologies.in/community-guidelines"): string {
  return [
    "📜 *CSC Community Guidelines*",
    tanglish ? "_WhatsApp group-ku namma code of conduct_" : "_Our code of conduct for the WhatsApp groups_",
    "",
    "✅ *Welcome*",
    tanglish ? "• Unga *introduction* & startup pathi" : "• Your *introduction* and your startup",
    "• *Product showcases* and feedback requests",
    "• *Verified* events, grants and opportunities",
    "",
    "🚫 *Not allowed*",
    "• Sales pitches and advertisements",
    "• Unrelated group links",
    "• Private messages without permission",
    "• MLM, crypto, politics and religion",
    "",
    "⚖️ *If a rule is broken*",
    "• *Stage 1:* a warning, and the post is removed",
    "• *Stage 2:* suspension for 30 days",
    "• *Stage 3:* a permanent ban",
    "",
    `*${tanglish ? "Muzhu guidelines" : "Full guidelines"}:* ${url}`,
  ].join("\n");
}

/** A short introduction to the community, used when the assistant is not reachable. */
function aboutText(tanglish: boolean): string {
  return [
    "🌟 *Coimbatore Startup Community (CSC Circle)*",
    "",
    tanglish
      ? "Coimbatore & Western Tamil Nadu *founders*, *builders*, *students*, *mentors* & *investors*-a connect panra startup community."
      : "A startup community that connects *founders*, *builders*, *students*, *mentors* and *investors* in Coimbatore and Western Tamil Nadu.",
    "",
    tanglish ? "• *Membership:* free, normal-a 5 nimishathula approval" : "• *Membership:* free, usually approved within 5 minutes",
    "https://csc.logicintelligencetechnologies.in/membership",
    "• *Events:* https://csc.logicintelligencetechnologies.in/events",
    "• *WhatsApp group:* https://chat.whatsapp.com/HGWEu9dm7Jc6C3sH7V1PTB",
  ].join("\n");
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
    `*8* · 🏢 ${tanglish ? "CSC kooda partner aagunga" : "Partner with CSC"}`,
    `*BOOK* · 🎟️ ${tanglish ? "Event ticket book pannunga" : "Book an event ticket"}`,
    `*LOGIN* · 🔐 ${tanglish ? "Website login code" : "Get your website sign-in code"}`,
    "",
    CSC_WHATSAPP_FOOTER_PARTNER,
  ].join("\n");
}

/** The signature belongs under the menu and official notices. Under every answer it would only be noise. */
function withoutFooter(text: string): string {
  return text.endsWith(CSC_WHATSAPP_FOOTER) ? text.slice(0, -CSC_WHATSAPP_FOOTER.length).trimEnd() : text;
}

async function sendReplySafely(phone: string, text: string, messageType = "inbound_ai_reply"): Promise<void> {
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
      message_type: messageType,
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

  if (hasGuidelineIntent && hasCommunityIntent) return `${aboutText(lang === "tanglish")}\n\n${guidelinesText(lang === "tanglish")}`;
  if (hasGuidelineIntent) return guidelinesText(lang === "tanglish");
  if (hasCommunityIntent) return aboutText(lang === "tanglish");

  // Intent D: 5 Official WhatsApp Ecosystem Groups & Bios
  if (/(5 groups|five groups|whatsapp groups|ecosystem bios|group bios|mindsprint|announcements|business network|opportunities channel)/i.test(lower)) {
    return [
      "📢 *The five CSC WhatsApp groups*",
      "",
      "• *CSC Announcements:* official updates, posted by admins only",
      "• *CSC Circle:* the main discussion group for founders",
      "• *CSC Mind Sprint:* challenges and hackathons",
      "• *CSC Business Network:* business, corporate and investor links",
      "• *CSC Opportunities:* grants, funding and accelerator calls",
      "",
      "*Join here:* https://chat.whatsapp.com/HGWEu9dm7Jc6C3sH7V1PTB",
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
      ? "CSC Circle-yoda CTO & Head of Tech *Vikash Saravanan* (Founder & CEO, Logic Intelligence Technologies). Digital platform architecture and member verification-ah ivar than manage pannuvaar."
      : "*Vikash Saravanan* is the Chief Technology Officer (CTO) & Head of Tech for Coimbatore Startup Community (CSC Circle) and Founder & CEO of Logic Intelligence Technologies. He oversees digital platform architecture, software development, and member ID approvals.";
  }

  if (/(who (is|are) (the )?)?(ceo|chief executive)\b|mirra/i.test(lower)) {
    return lang === "tanglish"
      ? "CSC Circle-yoda CEO *Mirra Mahendran* aavarga (PSG Institute of Advanced Studies). Day-to-day operations and structured execution-ah ivar than lead pannuvaanga."
      : "*Mirra Mahendran* is the Chief Executive Officer (CEO) of Coimbatore Startup Community (CSC Circle). Pursuing International Business at PSG IAS, she drives day-to-day operations and execution.";
  }

  if (isFounderQuery) {
    return lang === "tanglish"
      ? "Coimbatore Startup Community-ah start pannadhu *K. N. Reyash* (Founder, Belvoria) and *E. R. Sharan* (Co-Founder, Founder of CECIL Groups). Digital partner: Logic Intelligence Technologies."
      : "Coimbatore Startup Community was founded by *K. N. Reyash* (Founder, Belvoria) and *E. R. Sharan* (Co-Founder, Founder of CECIL Groups). Digital partner: Logic Intelligence Technologies.";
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
      "👥 *CSC Leadership Team*",
      "",
      "• *Founder & President:* K. N. Reyash (Founder, Belvoria)",
      "• *Co-Founder & Vice President:* E. R. Sharan (Founder, CECIL Groups)",
      "• *CEO:* Mirra Mahendran (PSG IAS)",
      "• *CTO:* Vikash Saravanan (Founder & CEO, Logic Intelligence Technologies)",
      "• *CCO:* Swathi (Community Engagement & Member Support)",
      "• *COO:* Kishore C. (Founder, APARÈ Clothing)",
      "• *CBO:* Jaibharath V. (Founder, Flickkora Agency)",
      "",
      "Digital partner: *Logic Intelligence Technologies*",
    ].join("\n");
  }

  // Intent F: Membership Inquiries
  if (/membership|free|join|cost|fees|fee/i.test(lower)) {
    return lang === "tanglish"
      ? "CSC Circle membership *free*. Normal-a *5 nimishathula* approval kedaikum. Join panna: https://csc.logicintelligencetechnologies.in/membership"
      : "Membership in CSC Circle is *free* and usually approved within *5 minutes*. Join here: https://csc.logicintelligencetechnologies.in/membership";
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
      "💰 *Funding and Opportunities*",
      "",
      "• *TANSEED:* seed grant by StartupTN",
      "• *SISFS:* Startup India Seed Fund Scheme, given through incubators",
      "",
      "Please check the amounts and dates on the official websites. Opportunities listed by CSC are here:",
      "https://csc.logicintelligencetechnologies.in/opportunities",
    ].join("\n");
  }

  // Nothing matched
  if (lang === "tanglish") {
    return "Vanakkam! Coimbatore Startup Community-ku varaverkirom. Instant navigation-ku */menu* illa commands list-ku */help* send pannunga.";
  }
  return "Welcome to Coimbatore Startup Community (CSC Circle)! Reply */menu* for our quick options or */help* for all slash commands.";
}
