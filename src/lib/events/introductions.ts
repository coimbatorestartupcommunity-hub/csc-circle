import { TOPICS, type Topic } from "@/lib/content/topics";

/** Three people whom a guest should meet at an event. */
export const INTRODUCTIONS = 3;

export interface Guest {
  registrationId: string;
  userId: string | null;
  name: string;
  lookingFor: Topic[];
  canHelpWith: Topic[];
}
export interface Match { guest: Guest; reasons: string[] }

/** The same small number for the same two people, so that guests without a common topic are spread evenly. */
function mix(a: string, b: string): number {
  const text = a < b ? `${a}${b}` : `${b}${a}`;
  let value = 2166136261;
  for (let i = 0; i < text.length; i++) value = Math.imul(value ^ text.charCodeAt(i), 16777619);
  // Names that look alike must not end up beside each other.
  value = Math.imul(value ^ (value >>> 16), 2246822507);
  value = Math.imul(value ^ (value >>> 13), 3266489909);
  return (value ^ (value >>> 16)) >>> 0;
}
const both = (one: Topic[], other: Topic[]) => one.filter((topic) => other.includes(topic));
const names = (topics: Topic[]) => topics.map((topic) => TOPICS[topic].toLowerCase()).join(" and ");

/** People who can help this guest come first, then people whom the guest can help, then people with the same interest. */
export function matchesFor(me: Guest, everybody: Guest[], count = INTRODUCTIONS): Match[] {
  return everybody
    .filter((guest) => guest.registrationId !== me.registrationId && (!me.userId || guest.userId !== me.userId))
    .map((guest) => {
      const helpsMe = both(me.lookingFor, guest.canHelpWith), iHelp = both(guest.lookingFor, me.canHelpWith), same = both(me.lookingFor, guest.lookingFor);
      const reasons = [helpsMe.length ? `Can help you with ${names(helpsMe)}` : "", iHelp.length ? `Looks for help with ${names(iHelp)}, which you offer` : "", !helpsMe.length && !iHelp.length && same.length ? `Is also looking for ${names(same)}` : ""].filter(Boolean);
      return { guest, reasons, score: helpsMe.length * 3 + iHelp.length * 2 + (helpsMe.length && iHelp.length ? 2 : 0) + same.length };
    })
    .sort((a, b) => b.score - a.score || mix(me.registrationId, a.guest.registrationId) - mix(me.registrationId, b.guest.registrationId))
    .slice(0, count)
    .map(({ guest, reasons }) => ({ guest, reasons }));
}
