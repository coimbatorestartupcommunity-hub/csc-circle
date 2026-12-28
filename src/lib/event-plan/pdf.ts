import "server-only";

import { byMonth, PLAN_STATES, PLAN_STEPS, priceText, type EventPlan, type PlanStep } from "@/lib/event-plan/rules";
import { formatEventTime } from "@/lib/format";
import { Booklet, type Cell } from "@/lib/pdf/booklet";
import { teamAddress } from "@/lib/team/addresses";

const day = new Intl.DateTimeFormat("en-IN", { weekday: "long", day: "numeric", month: "long", timeZone: "Asia/Kolkata" });
const rupees = (paise: number) => `₹${(paise / 100).toLocaleString("en-IN")}`;

const COLUMNS = [{ title: "Date and time", width: 21 }, { title: "Event", width: 39 }, { title: "Tick when done", width: 20 }, { title: "Leader, new date or time", width: 20 }];

export interface CalendarExtras {
  /** Paragraphs and lists after the months, such as the dates of the team meetings. */
  sections?: { title: string; text?: string; list?: string[] }[];
}

/** The plan of a year as a document to work with: every event has its boxes to tick and lines for changes. */
export async function eventCalendarPdf(year: number, plans: EventPlan[], extras: CalendarExtras = {}, today = new Date()): Promise<Uint8Array> {
  const made = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Kolkata" }).format(today);
  const book = await Booklet.create({ title: `Event Calendar ${year}`, subtitle: "Coimbatore Startup Community: our events from January to December", meta: `Working copy of ${made}. A date counts only when all its boxes are ticked.`, content: [plans, extras] });
  const active = plans.filter((plan) => plan.state !== "cancelled");
  const main = active.filter((plan) => !plan.online);
  book.heading("The year in short", 90);
  book.list([
    `**${main.length} main events** and **${active.length - main.length} online sessions**`,
    `**${main.reduce((sum, plan) => sum + (plan.seats ?? 0), 0).toLocaleString("en-IN")} seats** at the main events`,
    `Tickets if every seat were sold: **${rupees(main.reduce((sum, plan) => sum + (plan.seats ?? 0) * (plan.pricePaise ?? 0), 0))}**. Sponsor goal: **${rupees(main.reduce((sum, plan) => sum + (plan.sponsorGoalPaise ?? 0), 0))}**. Both are targets before costs, not a forecast.`,
    "**Rule for every event:** sponsors and costs are fixed before ticket sales start",
  ]);
  for (const { month, plans: entries } of byMonth(plans)) {
    const rows = entries.map((plan): Cell[] => {
      const facts = plan.online
        ? "Online, free of charge"
        : [plan.seats ? `${plan.seats} seats` : "", plan.pricePaise === 0 ? "free for visitors" : priceText(plan.pricePaise), plan.sponsorGoalPaise ? `sponsor goal ${rupees(plan.sponsorGoalPaise)}` : ""].filter(Boolean).join(", ");
      const steps = (Object.keys(PLAN_STEPS) as PlanStep[]).filter((step) => !plan.online || step === "called" || step === "dateOk");
      return [
        `**${day.format(new Date(plan.startsAt))}**\n${formatEventTime(plan.startsAt)} to ${formatEventTime(plan.endsAt)}`,
        [`**${plan.title}**`, plan.online ? "" : plan.place, plan.partner ? `With ${plan.partner}` : "", facts, plan.state === "cancelled" ? PLAN_STATES.cancelled : ""].filter(Boolean).join("\n"),
        { boxes: [...steps.map((step) => ({ label: plan.online && step === "called" ? "Speaker called" : PLAN_STEPS[step], done: plan[step] })), { label: "On the website", done: Boolean(plan.eventSlug) }] },
        plan.lead ? { text: teamAddress(plan.lead)?.name ?? plan.lead } : { lines: plan.online ? 2 : 4 },
      ];
    });
    // A month stays together on one page.
    book.heading(month, Math.min(book.tableHeight(COLUMNS, rows), 560));
    book.table(COLUMNS, rows);
  }
  for (const section of extras.sections ?? []) {
    book.heading(section.title, 50);
    if (section.text) book.para(section.text);
    if (section.list) book.list(section.list);
  }
  return book.save(`CSC Event Calendar ${year}`);
}
