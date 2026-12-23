import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { containsTamilScript, isAcceptableAgentReply } from "@/lib/services/agent-language";
import { featuredEventPromptSection } from "@/lib/services/featured-event";
import { SITE_URL } from "@/lib/services/whatsapp-links";

/** The WhatsApp assistant's answers, written by Logic Super Intelligence through the Logic API (LOGIC_API_KEY). */

const LOGIC_API_URL = "https://api.logicintelligencetechnologies.in/v1/chat/completions";
const LOGIC_MODEL = "logic-core-1.0";
/** The API keeps the first 8000 characters of the instructions, so the rules come first and the notes last. */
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

WHAT PEOPLE CAN SEND HERE: *BOOK* (book an event), *PASS* (get their event pass), *EVENTS*, *LOGIN* (website sign-in code), *SUPPORT* (reach an organiser), *IDEA <topic>*, *MENU*. Mention one only when it solves their request.`;

const FACTS = `FACTS
- CSC Circle, set up in 2026, is a founder-first startup community for Coimbatore and Western Tamil Nadu. Motto: Connect • Build • Grow. For founders, builders, developers, students with ideas, investors and mentors.
- Membership is free, usually approved within about 5 minutes: ${SITE_URL}/membership
- Membership card (Coimbatore Startup Community Membership ID Card) and event passes: ${SITE_URL}/profile/id-card
- To join: open the membership page, sign in with Google or email and fill in the form. No fee and no registered company needed.
- Refunds for paid events: full refund to the original payment method if the booking is cancelled at least 48 hours before the start, by email with the payment reference. No refund after that or for not attending. If the organisers cancel and do not reschedule, everyone is refunded. Refunds take 5 to 7 business days.
- Payments: made only on the event page through our secure online checkout (UPI, cards, netbanking, wallets), processed by Cashfree Payments.
- Personal data: kept in a protected database in Seoul, South Korea. Phone numbers are private. Details and deletion requests: ${SITE_URL}/privacy
- Links: events ${SITE_URL}/events | directory ${SITE_URL}/directory | opportunities ${SITE_URL}/opportunities | resources ${SITE_URL}/resources | collaborations ${SITE_URL}/collaborations | guidelines ${SITE_URL}/community-guidelines | WhatsApp group https://chat.whatsapp.com/HGWEu9dm7Jc6C3sH7V1PTB
- Leadership: Founder *K. N. Reyash* (Belvoria); Co-Founder *E. R. Sharan* (CECIL Groups); CEO *Mirra Mahendran* (PSG IAS); CTO *Vikash Saravanan* (Founder & CEO, Logic Intelligence Technologies); CCO *Swathi*; COO *Kishore C* (APARÈ Clothing); CBO *Jaibharath V* (Flickkora Agency).
- Technology partner: Logic Intelligence Technologies, https://www.logicintelligencetechnologies.in
- Five WhatsApp groups: CSC Announcements (official updates, admins only), CSC Circle (main founder discussion), CSC Mindsprint (challenges and hackathons), CSC Business Network (B2B, corporate and investor links), CSC Opportunities (grants, funding and accelerator calls).
- Grants often asked about: TANSEED (Startup TN), SISFS (Startup India Seed Fund). Send people to the opportunities page for current details.
- Group rules: introductions, product showcases, feedback requests and verified opportunities are welcome. Sales pitches, unrelated group links, MLM or crypto, cold private messages, politics and religion are not. First a warning, then a 30-day suspension, then a permanent ban.
- Email: coimbatorestartupcommunity@gmail.com. WhatsApp: +1 555-823-1801.`;

const eventDate = new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "full", timeStyle: "short" });

/** Upcoming published events, read live from the website's database. Null when they could not be read. */
export async function upcomingEvents(): Promise<Array<{ title: string; when: string; url: string }> | null> {
  try {
    const { data, error } = await createAdminClient()
      .from("events")
      .select("title, slug, starts_at")
      .eq("status", "published")
      .gte("starts_at", new Date().toISOString())
      .order("starts_at", { ascending: true })
      .limit(5);
    if (error || !data) return null;
    return data.flatMap((e) => (e.starts_at ? [{ title: e.title, when: `${eventDate.format(new Date(e.starts_at))} IST`, url: `${SITE_URL}/events/${e.slug}` }] : []));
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
      .map(({ d }) => `- ${d.title}: ${String(d.content).replace(/\s+/g, " ").trim().slice(0, 600)}`)
      .join("\n");
  } catch {
    return "";
  }
}

/** Repeated at the very end, where the model pays most attention. */
const REMINDER = `BEFORE YOU SEND, CHECK
- Is the topic CSC Circle, its events, membership, startups or grants? If not, reply only with one line saying that you help with CSC Circle questions. Never write code, essays or homework.
- Every fact, link and command comes from this text. The only commands are BOOK, PASS, EVENTS, LOGIN, SUPPORT, IDEA and MENU.
- Say "our secure online checkout"; name Cashfree Payments only when asked which company processes payments.
- Never describe or price the services of Logic Intelligence Technologies. For those, reply only: "For Logic Intelligence Technologies services, please write to hello@logicintelligencetechnologies.in."
- A paid person without a pass: check the spam folder, send *PASS* here, and if it is still missing after 30 minutes email coimbatorestartupcommunity@gmail.com with the payment reference.
- The answer is short and starts with the answer itself.`;

async function buildInstructions(question: string): Promise<string> {
  const [events, notes] = await Promise.all([upcomingEvents(), knowledgeNotes(question)]);
  const eventBlock = !events
    ? `UPCOMING EVENTS: not available right now. Send people to ${SITE_URL}/events`
    : events.length
      ? `UPCOMING EVENTS (complete list)\n${events.map((e) => `- ${e.title}, ${e.when}, ${e.url}`).join("\n")}`
      : "UPCOMING EVENTS: none announced yet. Say so when asked. Events in the notes below are over.";
  const facts = [RULES, `Today is ${eventDate.format(new Date())} IST.`, eventBlock, FACTS, notes && `NOTES THAT MAY HELP\n${notes}`, featuredEventPromptSection()]
    .filter(Boolean)
    .join("\n\n")
    .slice(0, MAX_INSTRUCTIONS - REMINDER.length - 2);
  return `${facts}\n\n${REMINDER}`;
}

/** The recent chat with this person, oldest first, so a follow-up such as "and the price?" is understood. */
async function recentTurns(phone: string): Promise<Turn[]> {
  try {
    const { data, error } = await createAdminClient()
      .from("whatsapp_message_outbox")
      .select("message_type, message_payload, created_at")
      .eq("recipient_phone", phone)
      .in("message_type", ["inbound_user_message", "inbound_ai_reply"])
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
  if (hasUnsupportedClaim(reply, source)) return { retry: "Answer again using only the prices and links in your instructions. If the answer is not there, say so." };
  return { reply: reply.trim() };
}

/** The model knows the partner company's own price list, so questions about its services get a fixed answer. */
const PARTNER_SERVICES_REPLY = "This number is for *CSC Circle* questions. For Logic Intelligence Technologies services, please write to hello@logicintelligencetechnologies.in.";
function asksAboutPartnerServices(question: string): boolean {
  return /\b(?:LIT|Lit)\b|logic intelligence/i.test(question.replace(/\blit\b/g, "")) && /\b(price|pricing|cost|rate|charge|quote|website|app|software|build|develop|service|product|hire)/i.test(question);
}

/** Returns the answer, or null when Logic is unavailable, so the caller can use the built-in answers instead. */
export async function askLogic(phone: string, question: string): Promise<string | null> {
  const key = process.env.LOGIC_API_KEY?.trim();
  if (!key) return null;
  if (asksAboutPartnerServices(question)) return PARTNER_SERVICES_REPLY;
  const [instructions, history] = await Promise.all([buildInstructions(question), recentTurns(phone)]);
  // The webhook saves the question before it is answered, so it is normally the last saved turn as well.
  if (history.at(-1)?.role === "user" && history.at(-1)?.content === question.slice(0, 1_500)) history.pop();
  const asked = question.slice(0, 4_000) + (containsTamilScript(question) ? "\n\n(Reply in Tanglish: Tamil written with English letters only.)" : "");
  const send = (note = "") =>
    requestAnswer(
      key,
      [{ role: "system", content: instructions }, ...history.slice(-HISTORY_MESSAGES), { role: "user", content: note ? `${asked}\n\n(${note})` : asked }],
      instructions,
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
