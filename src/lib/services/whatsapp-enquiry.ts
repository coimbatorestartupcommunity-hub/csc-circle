import { siteConfig } from "@/lib/content/site";
import { SITE_URL } from "@/lib/services/whatsapp-links";

/**
 * People who write to the CSC number because they want something from the team: a partnership, a sponsorship, a promotion
 * and so on. The team has to decide these, so the assistant does not answer them itself: it passes the message on, says
 * what happens next and asks for the details that are missing.
 */
export type EnquiryKind = "partner" | "sponsor" | "promotion" | "venue" | "speaker" | "press" | "volunteer";

const deskEmail = (role: string) => siteConfig.leadershipDesks.find((desk) => desk.role.includes(role))?.email ?? siteConfig.social.adminEmail;

interface Kind { title: string; topic: RegExp; en: [heading: string, ask: string]; ta: [heading: string, ask: string]; email: string; link?: string; note?: [en: string, ta: string] }

/** The first one that fits wins, so the clearer words come first. */
export const ENQUIRIES: Record<EnquiryKind, Kind> = {
  sponsor: {
    title: "Sponsor Enquiry", topic: /\b(sponsor\w*|title partner|fund (your|the|an?) events?)\b/i,
    en: ["Thank you for thinking of sponsoring CSC", "Your company, and the kind of event you would like to support"],
    ta: ["CSC-ku sponsor panna ninaichadhukku nandri", "Unga company, endha maadhiri event-ku support panna virumbureenga"],
    email: deskEmail("Vice President"), link: `${SITE_URL}/collaborations#propose`,
  },
  promotion: {
    title: "Promotion Enquiry", topic: /\b(promot\w*|advert\w*|shout ?outs?|paid (post|partnership|promotion)s?|influencers?|(share|post|publish|announce) (about )?(our|my) (event|post|poster|brand|product|startup|page|company|course)|media partner\w*|(marketing|brand|social media) (campaign|collab\w*)s?)\b/i,
    en: ["Thank you for your promotion request", "What you would like to promote, with a link, and until when"],
    ta: ["Unga promotion request-ku nandri", "Enna promote pannanum, adhoda link, eppo varaikkum"],
    email: deskEmail("Brand"),
    note: ["Please do not post advertisements in our groups. The team decides about joint promotions.", "Namma groups-la advertisement podaadheenga. Joint promotion pathi team mudivu pannuvaanga."],
  },
  venue: {
    title: "Venue Offer", // Only an offer. Whoever asks for the venue of an event gets it from the assistant.
    topic: /\b(we have|i have|our|offer\w*|provide|give you|available|you can use|free of cost|tharen|tharom|kudukk\w*|irukku)\b.*\b(venue|hall|auditorium|co-?working space|office space|event space)\b|\b(venue|hall|auditorium|co-?working space|office space|event space)\b.*\b(offer\w*|available|you can use|free of cost|for your events?|host (your|csc) \w+|tharen|tharom|kudukk\w*)\b/i,
    en: ["Thank you for offering a place for our events", "The address, the number of seats, and whether there is a rent"],
    ta: ["Event-ku idam tharen nu sonnadhukku nandri", "Address, evlo seat, rent irukka illaya"],
    email: deskEmail("Operating"),
  },
  speaker: {
    title: "Speaker or Mentor Offer", topic: /\b((guest |key ?note )?speakers?|(be|become|as|join as) an? (mentor|judge|jury|trainer)|(give|conduct|take|handle) an? (talk|session|workshop|masterclass|seminar)|mentor (your|the|startups|founders|students|members))\b/i,
    en: ["Thank you for offering your knowledge", "Your topic, your experience, and a link such as LinkedIn"],
    ta: ["Unga experience-a share panna virumbinadhukku nandri", "Unga topic, experience, LinkedIn maadhiri oru link"],
    email: deskEmail("Operating"), link: `${SITE_URL}/events#host`,
  },
  press: {
    title: "Press Enquiry", topic: /\b(press|journalists?|reporters?|news ?(paper|channel|portal)s?|magazine|podcasts?|interview (with|the|your|you)|media (house|coverage|enquiry|inquiry|request))\b/i,
    en: ["Thank you for your interest in CSC", "The name of your media, your questions, and your deadline"],
    ta: ["CSC mela interest kaattinadhukku nandri", "Unga media per, unga questions, eppo kulla venum"],
    email: deskEmail("Brand"),
  },
  volunteer: {
    title: "Volunteer Offer", topic: /\b(volunteer\w*|join (your|the) (core )?team|work (with|for) (csc|you|your team)|(intern|internship) (at|in|with) (csc|you|your)|campus ambassador)\b/i,
    en: ["Thank you for wanting to help", "What you would like to do, and how many hours a week you have"],
    ta: ["Help panna virumbinadhukku nandri", "Enna panna pudikkum, vaarathukku evlo neram irukku"],
    email: deskEmail("Community"),
  },
  partner: {
    title: "Partnership Enquiry", topic: /\b(partner\w*|collab\w*|tie[- ]?ups?|mou|co-?host\w*|associate with (you|csc)|(work|do something) together|joint (event|programme|program|venture|initiative))\b/i,
    en: ["Thank you for your interest in working with CSC", "What you would like to do together, and in which month"],
    ta: ["CSC kooda serndhu work panna virumbinadhukku nandri", "Serndhu enna pannalaam, endha maasathula"],
    email: deskEmail("Vice President"), link: `${SITE_URL}/collaborations#propose`,
  },
};

/** Somebody wants something, in English or Tanglish. */
const WANTS = /\b(i|i'm|im|we|we're|our|us|my|me|want\w*|would|like to|interested|looking|propos\w*|offer\w*|can|could|how (to|do)|please|pls|enquir\w*|inquir\w*|regarding|discuss\w*|apply|become|become a|need|request\w*|opportunit\w*|naan|naanga|naama|enga|engalukku|enakku|venum|pannanum|pannalaa?m|panna|pannuveengala|mudiyuma|virumb\w*|seiyanum|tharen|tharom|serndhu|kooda)\b/i;
/** Questions about what exists already. The assistant answers them from the website. */
const ASKS_ABOUT_CSC = /^\s*(who|which|what|when|where|show|list|yaaru?|enna|edhu|ethu|eppo|enga)\b(?!.*\b(can (i|we)|should (i|we)|do (i|we)|(i|we) (can|need|have to|should|must|want)|to (become|be|sponsor|partner|promote|collaborate)|mudiyum|pannanum)\b)/i;
const ABOUT_THE_COMPANY = /\b(digital|technology|technical|tech)\s+partner/i;
const CO_FOUNDER = /\b(co-?founder|business partner|life partner)\b/i;
/** Members who look for each other find themselves on the CSC Profiles page. */
const OTHER_MEMBERS = /\bwith (an?other|other|some|an?) (founders?|members?|startups?|developers?|designers?)\b(?! (community|communities|circle|event))/i;
const EXISTING_BOOKING = /\b(refund|payment|paid(?! (post|partnership|promotion|marketing|campaign|ad)s?\b)|ticket|pass|booking|registered|qr)\b/i;

export function detectEnquiry(text: string): EnquiryKind | null {
  const message = text.trim();
  if (message.length < 6 || ASKS_ABOUT_CSC.test(message) || ABOUT_THE_COMPANY.test(message) || CO_FOUNDER.test(message) || OTHER_MEMBERS.test(message) || EXISTING_BOOKING.test(message)) return null;
  const words = message.split(/\s+/).length;
  const kind = (Object.keys(ENQUIRIES) as EnquiryKind[]).find((key) => ENQUIRIES[key].topic.test(message));
  // "Sponsorship" or "Collaboration?" alone is a request as well.
  return kind && (words <= 3 || WANTS.test(message)) ? kind : null;
}

/** Whether the message already says who writes and what they want, so that nothing has to be asked again. */
export function hasDetails(text: string): boolean {
  const words = text.trim().split(/\s+/).length;
  return words >= 40 || (words >= 14 && /(\b(i am|i'm|this is|my name|we are|from|on behalf of|naan|per)\b|@|\d{10})/i.test(text));
}

export function enquiryReply(kind: EnquiryKind, detailed: boolean, tanglish: boolean): string {
  const { en, ta, email, link, note } = ENQUIRIES[kind];
  const [heading, ask] = tanglish ? ta : en;
  return [
    `🤝 *${heading}*`,
    "",
    tanglish ? "Unga message-a namma *team*-ku anuppittom. Avanga ungalukku badhil solluvaanga." : "We have passed your message to our *team*. They will answer you.",
    ...(detailed ? [] : [
      "",
      tanglish ? "Seekiram badhil solla, idha *ore message*-la anuppunga:" : "To answer you quickly, please send this in *one message*:",
      tanglish ? "• Unga *peyar*, organisation, oor" : "• Your *name*, organisation and city",
      `• ${ask}`,
      tanglish ? "• Unga *email* illa phone number" : "• Your *email* or phone number",
    ]),
    ...(note ? ["", tanglish ? note[1] : note[0]] : []),
    "",
    ...(link ? [`${tanglish ? "Website form" : "Form on our website"}: ${link}`] : []),
    `✉️ ${email}`,
  ].join("\n");
}
