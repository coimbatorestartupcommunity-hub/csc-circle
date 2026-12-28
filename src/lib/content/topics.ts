/**
 * What members look for and what they can help with. Both lists use the same words, so that one person's question finds
 * another person's answer: on the CSC Profiles page and in the introductions at events.
 */
export const TOPICS = {
  co_founder: "Co-founder or team",
  customers: "Customers and sales",
  funding: "Funding and investors",
  technology: "Product and technology",
  design: "Design and branding",
  marketing: "Marketing and social media",
  legal_finance: "Legal, tax and finance",
  mentoring: "Mentoring and advice",
  suppliers: "Manufacturing and suppliers",
  jobs: "Jobs and internships",
} as const;
export type Topic = keyof typeof TOPICS;
export const TOPIC_KEYS = Object.keys(TOPICS) as [Topic, ...Topic[]];
/** Three choices keep the lists meaningful. */
export const MAX_TOPICS = 3;

export const isTopic = (value: unknown): value is Topic => typeof value === "string" && value in TOPICS;
export const topicsOf = (value: unknown): Topic[] => (Array.isArray(value) ? value.filter(isTopic) : []);
export const topicList = (topics: Topic[]): string => topics.map((topic) => TOPICS[topic]).join(", ");
