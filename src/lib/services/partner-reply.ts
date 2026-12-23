/** The CSC number answers only CSC questions; questions about the partner company go to the company itself. */
const COMPANY = "Logic Intelligence Technologies";
const COMPANY_PHONE = "+91 75500 67712";
const COMPANY_EMAIL = "hello@logicintelligencetechnologies.in";

const NAMES_COMPANY = /logic\s*intelligen|\bL\.?I\.?T\b|லாஜிக்\s*இன்ட/;
const LOWERCASE_LIT = /\b(?:what is|what's|who is|about|contact|company|services?|website|price)\b.*\blit\b|\blit\b.*\b(?:company|services?|website|contact|price|number|pathi|patthi|enna|yaaru)\b/i;
const ASKS_FOR_PARTNER = /\b(?:digital|technology|technical|tech)\s+partner/i;
/** The CTO is a CSC leader, so questions about him stay with the CSC assistant. */
const CSC_LEADER = /\b(?:vikash|cto|chief technology)\b/i;

export function partnerReply(question: string, tanglish: boolean): string | null {
  const contact = `📞 WhatsApp: *${COMPANY_PHONE}*\n✉️ Email: ${COMPANY_EMAIL}`;
  if (ASKS_FOR_PARTNER.test(question)) {
    return tanglish
      ? `CSC Circle-oda digital partner *${COMPANY}*. Company pathi therinjukka:\n${contact}`
      : `Our digital partner is *${COMPANY}*. To know more about the company:\n${contact}`;
  }
  const named = NAMES_COMPANY.test(question) || /logic\s*intelligen/i.test(question) || LOWERCASE_LIT.test(question);
  if (!named || CSC_LEADER.test(question)) return null;
  return tanglish
    ? `Indha number *CSC Circle* kelvigalukku mattum. *${COMPANY}* pathi therinjukka, avangalukku message pannunga:\n${contact}`
    : `This number answers *CSC Circle* questions only. For *${COMPANY}*, please message the company directly:\n${contact}`;
}
