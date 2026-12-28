/** One person in the Founder Directory, as signed-in visitors see the card. */
export interface DirectoryPerson {
  id: string;
  /** Set for active members with a public CSC Profile. */
  memberId: string | null;
  name: string;
  photoUrl: string | null;
  role: string | null;
  city: string | null;
  business: string | null;
  industry: string | null;
  stage: string | null;
  about: string | null;
  website: string | null;
}

/** One person who answered the member survey, as the team sees it. */
export interface SurveyPerson {
  id: string;
  name: string;
  business: string;
  city: string | null;
  email: string;
  answeredAt: string;
  isMember: boolean;
  hasAccount: boolean;
  /** Published a startup of their own, which is shown instead of this card. */
  ownListing: boolean;
  shown: boolean;
  approved: boolean;
  hidden: boolean;
  choice: "yes" | "no" | null;
  choiceAt: string | null;
  askedAt: string | null;
  askedTimes: number;
}

const THREE_DAYS = 3 * 86_400_000;
/** Nobody is asked twice within three days, and nobody who has answered. */
export const canAsk = (person: SurveyPerson, now = Date.now()): boolean =>
  person.approved && !person.hidden && !person.ownListing && person.choice === null && (!person.askedAt || now - Date.parse(person.askedAt) > THREE_DAYS);

/** Emails arrive between 8 am and 8 pm in India. At night they wait until 10 am. */
export function arrivalTime(now = new Date()): Date | null {
  const india = new Date(now.getTime() + 5.5 * 3_600_000);
  const hour = india.getUTCHours();
  if (hour >= 8 && hour < 20) return null;
  const morning = Date.UTC(india.getUTCFullYear(), india.getUTCMonth(), india.getUTCDate() + (hour >= 20 ? 1 : 0), 10);
  return new Date(morning - 5.5 * 3_600_000);
}
