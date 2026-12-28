import { z } from "zod";
import { TEAM_ADDRESSES } from "@/lib/team/addresses";
import { fromIstInput } from "@/lib/time";

/** The plan of the year: events that are only an idea yet, are being talked about, or are confirmed. */
export const PLAN_STATES = { idea: "Idea", talking: "In talks", confirmed: "Confirmed", cancelled: "Cancelled" } as const;
export type PlanState = keyof typeof PLAN_STATES;

export const PLAN_STEPS = { called: "Partner called", dateOk: "Date confirmed", hallOk: "Hall confirmed", sponsorOk: "Sponsor confirmed" } as const;
export type PlanStep = keyof typeof PLAN_STEPS;

export interface EventPlan extends Record<PlanStep, boolean> {
  id: string;
  online: boolean;
  title: string;
  startsAt: string;
  endsAt: string;
  place: string;
  partner: string;
  seats: number | null;
  /** Null when nobody has decided it yet, 0 for a free event. */
  pricePaise: number | null;
  sponsorGoalPaise: number | null;
  /** Address of the person who leads the event. */
  lead: string | null;
  state: PlanState;
  notes: string;
  /** The event on the website, once it exists. */
  eventId: string | null;
  eventSlug: string | null;
}

const rupees = z.number().int().min(0).max(1_000_000).nullable();
const known = new Set(TEAM_ADDRESSES.map((person) => person.email));
const schema = z.object({
  online: z.boolean(),
  title: z.string().trim().min(3, "Enter a title for the event.").max(140, "The title is too long."),
  start: z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/, "Choose the date and the start time."),
  minutes: z.number().int().min(15, "Choose how long it takes.").max(720, "Choose how long it takes."),
  place: z.string().trim().max(140, "The place is too long."),
  partner: z.string().trim().max(200, "The partner text is too long."),
  seats: z.number().int().min(1).max(10_000).nullable(),
  price: rupees,
  sponsorGoal: rupees,
  lead: z.string().trim().toLowerCase().nullable(),
  state: z.enum(["idea", "talking", "confirmed", "cancelled"]),
  notes: z.string().trim().max(1000, "The note is too long."),
  eventId: z.uuid("Choose the event from the list.").nullable(),
});
export type PlanForm = z.infer<typeof schema>;
export type PlanValues = Omit<EventPlan, "id" | "eventSlug" | PlanStep>;

export function readPlanForm(form: unknown): { values: PlanValues; error: null } | { values: null; error: string } {
  const parsed = schema.safeParse(form);
  if (!parsed.success) return { values: null, error: parsed.error.issues[0]?.message ?? "Please check the form." };
  const { start, minutes, price, sponsorGoal, lead, ...rest } = parsed.data;
  const begins = fromIstInput(start);
  if (Number.isNaN(begins)) return { values: null, error: "Choose the date and the start time." };
  if (lead && !known.has(lead)) return { values: null, error: "Choose a person of the team as the leader." };
  return {
    values: { ...rest, lead: lead || null, startsAt: new Date(begins).toISOString(), endsAt: new Date(begins + minutes * 60_000).toISOString(), pricePaise: price === null ? null : price * 100, sponsorGoalPaise: sponsorGoal === null ? null : sponsorGoal * 100 },
    error: null,
  };
}

const month = new Intl.DateTimeFormat("en-IN", { month: "long", year: "numeric", timeZone: "Asia/Kolkata" });
export const monthName = (iso: string): string => month.format(new Date(iso));

/** The events of each month, in order. */
export function byMonth<T extends { startsAt: string }>(plans: T[]): { month: string; plans: T[] }[] {
  const months: { month: string; plans: T[] }[] = [];
  for (const plan of [...plans].sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt))) {
    const name = monthName(plan.startsAt);
    const last = months.at(-1);
    if (last?.month === name) last.plans.push(plan);
    else months.push({ month: name, plans: [plan] });
  }
  return months;
}

export const priceText = (paise: number | null): string => (paise === null ? "Price open" : paise === 0 ? "Free" : `₹${(paise / 100).toLocaleString("en-IN")}`);
