import "server-only";
import { LISTED_EVENTS } from "@/lib/events/listed";
import { createAdminClient } from "@/lib/supabase/admin";
import { containsTamilScript, isAcceptableAgentReply } from "@/lib/services/agent-language";
import { featuredEventPromptSection } from "@/lib/services/featured-event";
import { liveContentBlock } from "@/lib/services/whatsapp-live-content";
import { SITE_URL } from "@/lib/services/whatsapp-links";

/** The WhatsApp assistant's answers, written by Logic Super Intelligence through the Logic API (LOGIC_API_KEY). */

const LOGIC_API_URL = "https://api.logicintelligencetechnologies.in/v1/chat/completions";
const LOGIC_MODEL = "logic-core-1.0";
/** The API keeps the first 8000 characters of the instructions. The notes would not fit as well, so they travel with the question. */
const MAX_INSTRUCTIONS = 7_900;
const HISTORY_HOURS = 24;
const HISTORY_MESSAGES = 10;

type Turn = { role: "user" | "assistant"; content: string };

const RULES = `You are the official WhatsApp assistant of Coimbatore Startup Community (CSC Circle). You speak as the CSC Circle team. You are writing to a member of the public: never call them by a name unless they gave it in this chat.

HOW TO ANSWER
- Answer only what was asked, in the first line. No greeting, no introduction, no closing slogan, no extra facts, no menu.
- Usually 1 to 4 short lines. Use bullets only for real lists. Give a longer answer only when the person asks for detail.
- Bold only the key words, names, dates, prices and headings with *single asterisks*, never whole sentences. Use _underscores_ for a light emphasis such as a note. Start bullets with "• ".
- Use at most one or two fitting emojis (📅 date, 📍 place, 🎟️ ticket, 🪪 membership card, 🔗 link, ✅ done). None for serious topics such as complaints or payment problems.
- Write links in full, never as [text](link). No tables.
- Reply in the person's language: professional English, or friendly Tanglish (Tamil in English letters) if they write Tanglish or Tamil script. Never write Tamil script.
- Use only the facts below. If something is not there, say so plainly and give ${"coimbatorestartupcommunity@gmail.com"}. Never guess dates, prices, speakers or names.
- Never ask for passwords, one-time codes or card details. Never share another member's phone number or email. You cannot see payments, bookings or accounts.
- For other topics, say briefly that you help with CSC Circle questions.

WHAT PEOPLE CAN SEND HERE: *BOOK* (book an event), *PASS* (get their event pass), *CARD* (membership card and status), *EVENTS*, *LOGIN* (website sign-in code), *SUPPORT* (reach an organiser), *PARTNER* (partnership, sponsorship, promotion), *IDEA* and a topic, *MENU*. Mention one only when it solves their request.`;

const FACTS = `FACTS
- CSC Circle, set up in 2026, is a founder-first startup community for Coimbatore and Western Tamil Nadu. For founders, builders, developers, students with ideas, investors and mentors.
- Membership is free, usually approved within about 5 minutes. To join, open ${SITE_URL}/membership, sign in with Google or email and fill in the form. No registered company needed.
- Membership card and event passes: ${SITE_URL}/profile/id-card
- Refunds for paid events: in full, to the original payment method, if cancelled at least 48 hours before the start by email with the payment reference. None after that or for not attending. If the organisers cancel and do not reschedule, everyone is refunded. Takes 5 to 7 business days.
- Payments: only on the event page, through our secure online checkout (UPI, cards, netbanking, wallets), processed by Cashfree Payments.
- Personal data and deletion requests: ${SITE_URL}/privacy. Phone numbers are private.
- CSC Profiles, open to everyone: ${SITE_URL}/members. Search by what people look for or can help with, city and skills. Members edit theirs at ${SITE_URL}/profile/account
- Founder Directory: ${SITE_URL}/directory, sign-in needed, no phone numbers or emails shown. Add a startup at ${SITE_URL}/profile/startups/new; the CSC team reviews it before it is shown.
- Reviews of an event: only guests who were checked in, at ${SITE_URL}/profile/reviews
- Partnerships, events together with a college, community or company, sponsorship, promotion, venues, speakers, press, volunteers: the CSC team decides. Ask the person to send *PARTNER* here or use the form at ${SITE_URL}/collaborations. Never promise a price, a date or a yes.
- Advice for a startup: no consultation to book. Ask here, at ${SITE_URL}/contact, or find a member who can help in CSC Profiles.
- News: the CSC Announcements group and the events page. No news page, no resource library.
- Links, open without signing in: events ${SITE_URL}/events | opportunities, everybody can send one there ${SITE_URL}/opportunities | collaborations ${SITE_URL}/collaborations | guidelines ${SITE_URL}/community-guidelines | WhatsApp group https://chat.whatsapp.com/HGWEu9dm7Jc6C3sH7V1PTB
- Leadership: Founder & President *K. N. Reyash* (Belvoria); Co-Founder & Vice President *E. R. Sharan* (CECIL Groups); CEO *Mirra Mahendran* (PSG IAS); CTO *Vikash Saravanan* (Founder & CEO, Logic Intelligence Technologies); CCO *Swathi*; COO *Kishore C* (APARÈ Clothing); CBO *Jaibharath V* (Flickkora Agency).
- Digital partner: Logic Intelligence Technologies (WhatsApp +91 75500 67712, hello@logicintelligencetechnologies.in)
- Five WhatsApp groups: CSC Announcements (official updates), CSC Circle (main discussion), CSC Mind Sprint (challenges, hackathons), CSC Business Network (B2B, investors), CSC Opportunities (grants, programmes).
- A problem with a member or in a group: the report button at the end of ${SITE_URL}/community-guidelines, in confidence, or *SUPPORT* here.
- Email: coimbatorestartupcommunity@gmail.com. WhatsApp: +1 555-823-1801.`;

const eventDate = new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "full", timeStyle: "short" });

/** Upcoming published events, read live from the website's database. Null when they could not be read. */
export async function upcomingEvents(): Promise<Array<{ title: string; when: string; url: string; open: boolean }> | null> {
  try {
    const { data, error } = await createAdminClient()
      .from("events")
      .select("title, slug, starts_at, registration_state, registration_deadline")
      .eq("status", "published")
      .or(LISTED_EVENTS)
      .gte("starts_at", new Date().toISOString())
      .order("starts_at", { ascending: true })
      .limit(5);
    if (error || !data) return null;
    return data.flatMap((e) => (e.starts_at ? [{ title: e.title, when: `${eventDate.format(new Date(e.starts_at))} IST`, url: `${SITE_URL}/events/${e.slug}`, open: (e.registration_state ?? "open") === "open" && (!e.registration_deadline || Date.parse(e.registration_deadline) > Date.now()) }] : []));
  } catch {
    return null;
  }
}

const COMMON_WORDS = new Set("about after also and are can circle coimbatore community csc for from get have how the this what when where which who why will with you your startup please tell".split(" "));

function keywords(text: string): string[] {
  return [...new Set(text.toLowerCase().match(/[a-z0-9]{3,}/g) ?? [])].filter((w) => !COMMON_WORDS.has(w));
}

/** Notes that administrators publish under Admin → WhatsApp Agent → Knowledge: only the few that fit the question. */
async function knowledgeNotes(question: string): Promise<string> {
  const words = keywords(question);
  if (!words.length) return "";
  try {
    const { data, error } = await createAdminClient().from("csc_agent_knowledge_documents").select("title, content").eq("is_published", true).limit(300);
    if (error || !data) return "";
    return data
      .map((d) => {
        const title = String(d.title).toLowerCase();
        const content = String(d.content).toLowerCase();
        return { d, score: words.reduce((sum, w) => sum + (title.includes(w) ? 3 : 0) + (content.includes(w) ? 1 : 0), 0) };
      })
      .filter((x) => x.score >= 2)
      .sort((x, y) => y.score - x.score)
      .slice(0, 4)
      .map(({ d }) => `- ${d.title}: ${String(d.content).replace(/\s+/g, " ").trim().slice(0, 1_000)}`)
      .join("\n");
  } catch {
    return "";
  }
}

/** Repeated at the very end, where the model pays most attention. */
const REMINDER = `BEFORE YOU SEND, CHECK
- Is the topic CSC Circle, its events, membership, collaborations, jobs, opportunities, startups, grants, or a problem with a member or a group? If not, reply only with one line saying that you help with CSC Circle questions. Never write code, essays or homework.
- Every fact, link and command comes from this text. The only commands are BOOK, PASS, CARD, EVENTS, LOGIN, SUPPORT, PARTNER, IDEA and MENU.
- Say "our secure online checkout"; name Cashfree Payments only when asked which company processes payments.
- Never describe or price the services of Logic Intelligence Technologies. For those, reply only: "Please message Logic Intelligence Technologies on +91 75500 67712 or write to hello@logicintelligencetechnologies.in."
- A paid person without a pass: check the spam folder, send *PASS* here, and if it is still missing after 30 minutes email coimbatorestartupcommunity@gmail.com with the payment reference.
- The live website lists are complete. Never add templates, events, jobs or collaborations that are not in them, and give no details about an item beyond what is written here.
- The answer is short and starts with the answer itself.`;

async function buildInstructions(): Promise<string> {
  const [events, live] = await Promise.all([upcomingEvents(), liveContentBlock()]);
  const eventBlock = !events
    ? `UPCOMING EVENTS: not available right now. Send people to ${SITE_URL}/events`
    : events.length
      ? `UPCOMING EVENTS (complete list)\n${events.map((e) => `- ${e.title}, ${e.when}, registration ${e.open ? "open" : "closed"}, ${e.url}`).join("\n")}`
      : "UPCOMING EVENTS: none announced yet. Say so when asked. Events in the notes are over.";
  const parts = [RULES, `Today is ${eventDate.format(new Date())} IST.`, eventBlock, FACTS, featuredEventPromptSection()].filter(Boolean);
  // Rules, events and facts always fit. When the website is very full, the live lists lose their last lines instead.
  const room = MAX_INSTRUCTIONS - REMINDER.length - parts.join("\n\n").length - 6;
  let lists = live;
  while (lists.length > Math.max(room, 0)) lists = lists.slice(0, Math.max(lists.lastIndexOf("\n"), 0));
  if (lists) parts.splice(3, 0, lists);
  return `${parts.join("\n\n").slice(0, MAX_INSTRUCTIONS - REMINDER.length - 2)}\n\n${REMINDER}`;
}

/** The recent chat with this person, oldest first, so a follow-up such as "and the price?" is understood. */
async function recentTurns(phone: string): Promise<Turn[]> {
  try {
    const { data, error } = await createAdminClient()
      .from("whatsapp_message_outbox")
      .select("message_type, message_payload, created_at")
      .eq("recipient_phone", phone)
      .in("message_type", ["inbound_user_message", "inbound_ai_reply", "support_prompt", "support_confirmation", "support_reply"])
      .gte("created_at", new Date(Date.now() - HISTORY_HOURS * 3_600_000).toISOString())
      .order("created_at", { ascending: false })
      .limit(HISTORY_MESSAGES + 1);
    if (error || !data) return [];
    return data.reverse().flatMap((row): Turn[] => {
      const text = (row.message_payload as { text?: unknown } | null)?.text;
      if (typeof text !== "string" || !text.trim()) return [];
      return [{ role: row.message_type === "inbound_user_message" ? "user" : "assistant", content: text.trim().slice(0, 1_500) }];
    });
  } catch {
    return [];
  }
}

/** Common Tamil words in English letters. */
const TANGLISH =
  /\b(enna|yenna|epdi|eppadi|eppo|epo|eppa|enga|enge|yaaru|yaru|irukka|iruka|irukku|iruku|irukkaa|irukkum|edhavadhu|ethavathu|edhu|venum|venuma|vendum|vendaam|mudiyuma|mudiyala|panna|pannanum|pannunga|pannalam|kidaikkuma|kedaikuma|kudunga|sollunga|solunga|theriyuma|theriyala|puriyala|aagum|aaguma|aachu|adutha|unga|ungaloda|naan|enaku|enakku|vanakkam|nandri|illa|illaya)\b/i;

/** A pair of stars makes text bold only when no space stands right inside it. */
const cleanPairs = (line: string) => (line.match(/\*[^*]*\*/g) ?? []).every((pair) => pair.length > 2 && !/^\*\s|\s\*$/.test(pair));

/** Bold marks that touch letters on both sides show as plain stars on WhatsApp, so such a line loses its marks. */
export function repairBold(text: string): string {
  return text
    .replace(/\*\*/g, "*")
    .replace(/[\u2010\u2011]/g, "-")
    .replace(/≈\s*/g, "about ")
    // Stars around a link would become part of the link.
    .replace(/\*(https?:\/\/[^\s*]+)\*/g, "$1")
    // Dashes in a sentence look like a machine wrote it. Between numbers they mean "to".
    .replace(/(\d)\s*[–—]\s*(?=\d)/g, "$1-")
    .replace(/[ \t]*[–—][ \t]*/g, ", ")
    .split("\n")
    .map((line) => {
      // A whole sentence in bold with bold words inside: the outer marks go, the words stay bold.
      const inner = line.replace(/^(\s*)\*(.*)\*(\s*)$/, "$1$2$3");
      if (!cleanPairs(line) && inner !== line && cleanPairs(inner)) line = inner;
      const broken = /[\p{L}\p{N}]\*[\p{L}\p{N}]/u.test(line) || (line.match(/\*/g) ?? []).length % 2 === 1;
      return broken ? line.replace(/\s*\*\s*/g, " ").replace(/ +([.,;:!?])/g, "$1").trim() : line;
    })
    .join("\n");
}

const plainAmount = (text: string) => text.replace(/[\s,]/g, "");

/** True when the reply names a rupee amount or a link that is not in the text the model was given, so it was made up. */
export function hasUnsupportedClaim(reply: string, source: string): boolean {
  const known = plainAmount(source);
  const amounts = reply.match(/(?:₹|\brs\.?|\binr)\s*[\d,]*\d/gi) ?? [];
  if (amounts.some((a) => !new RegExp(`(?<!\\d)${plainAmount(a).replace(/\D/g, "")}(?!\\d)`).test(known))) return true;
  const links = reply.match(/https?:\/\/[^\s)*_]+/gi) ?? [];
  return links.some((l) => !source.includes(l.replace(/[.,;:!?]+$/, "").replace(/\/$/, "")));
}

type Attempt = { reply: string } | { retry: string } | null;

async function requestAnswer(key: string, messages: Array<{ role: string; content: string }>, source: string): Promise<Attempt> {
  const res = await fetch(LOGIC_API_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
    body: JSON.stringify({ model: LOGIC_MODEL, messages, max_tokens: 1_200, web_search: false }),
    signal: AbortSignal.timeout(25_000),
  });
  if (!res.ok) {
    console.warn(`[whatsapp-ai] Logic API answered with status ${res.status}`);
    return null;
  }
  const data = (await res.json()) as { choices?: Array<{ message?: { content?: unknown } }> };
  const reply = data.choices?.[0]?.message?.content;
  if (!isAcceptableAgentReply(reply)) return { retry: "Write the answer again in English letters only, short and complete. Do not use Tamil script." };
  if (reply.includes("```")) return { retry: "Never write code. Answer the question about CSC Circle in one or two sentences." };
  if (hasUnsupportedClaim(reply, source)) return { retry: "Answer again using only the prices and links in your instructions. If the answer is not there, say so." };
  return { reply: repairBold(reply.trim()) };
}

/** Homework and programming are not for this number. The model sometimes writes them anyway, so this is decided here. */
const OTHER_WORK = /\b(write|give|generate|create|make|fix|debug|solve|explain|need)\b.{0,40}\b(code|program|script|function|algorithm|sql|query|html|css|essay|poem|story|homework|assignment|exam answers?)\b/i;
export const asksForOtherWork = (question: string) => OTHER_WORK.test(question) && !/\b(csc|event|member|founder|developer|startup|team|qr|login|sign[- ]?in|otp|verification)\b/i.test(question);

/** Returns the answer, or null when Logic is unavailable, so the caller can use the built-in answers instead. */
export async function askLogic(phone: string, question: string): Promise<string | null> {
  const key = process.env.LOGIC_API_KEY?.trim();
  if (asksForOtherWork(question)) return TANGLISH.test(question) ? "Naan *CSC Circle* kelvigalukku mattum help pannuven. Events, membership illa startup pathi kelunga." : "I can only help with *CSC Circle*: events, membership, startups and opportunities.";
  if (!key) return null;
  const [instructions, notes, history] = await Promise.all([buildInstructions(), knowledgeNotes(question), recentTurns(phone)]);
  // The webhook saves the question before it is answered, so it is normally the last saved turn as well.
  if (history.at(-1)?.role === "user" && history.at(-1)?.content === question.slice(0, 1_500)) history.pop();
  const tanglish = containsTamilScript(question) || TANGLISH.test(question);
  const asked =
    question.slice(0, 4_000) +
    (notes ? `\n\n(Notes from the CSC team that may help. Use only what answers the question.\n${notes})` : "") +
    (tanglish
      ? "\n\n(Reply in Tanglish, which means Tamil sentences written with English letters, not English sentences. Example of the style: \"Ippo pudhu event edhuvum announce pannala. Announce aanadhum website-la paakalam.\")"
      : "");
  const send = (note = "") =>
    requestAnswer(
      key,
      [{ role: "system", content: instructions }, ...history.slice(-HISTORY_MESSAGES), { role: "user", content: note ? `${asked}\n\n(${note})` : asked }],
      `${instructions}\n${notes}`,
    );
  try {
    let attempt = await send();
    if (attempt && "retry" in attempt) attempt = await send(attempt.retry);
    return attempt && "reply" in attempt ? attempt.reply : null;
  } catch (error) {
    console.warn("[whatsapp-ai] Logic API could not be reached:", error instanceof Error ? error.name : "unknown error");
    return null;
  }
}
