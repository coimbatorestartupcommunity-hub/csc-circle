import { z } from "zod";
import { fromIstInput } from "@/lib/time";
import { TEAM_ADDRESSES } from "@/lib/team/addresses";

/** What a team meeting consists of, and what has to be filled in. Used by the form and checked again by the server. */

/** The team meets twice a month. The page shows how many meetings of a month are planned. */
export const MEETINGS_PER_MONTH = 2;
export const MEETING_LENGTHS = [30, 45, 60, 90, 120, 150, 180] as const;

/** "delivered" and "returned" are reported by Resend after sending. */
export type Delivery = "waiting" | "sent" | "delivered" | "returned" | "failed";

export interface TeamMeeting {
  id: string;
  title: string;
  purpose: string;
  /** One topic per line. */
  agenda: string;
  startsAt: string;
  endsAt: string;
  meetLink: string | null;
  recipients: string[];
  status: "draft" | "sent" | "cancelled";
  /** Counts the changes after sending. Emails about an older version are not sent any more. */
  revision: number;
  /** Whether the invitation tells everybody which access to the admin dashboard they get. */
  accessNote: boolean;
  /** A PDF that goes out with the invitation. */
  attachment: MeetingFile | null;
  /** One decision per line. */
  decisions: string;
  tasks: MeetingTask[];
  notesSentAt: string | null;
}

export interface MeetingFile {
  path: string;
  name: string;
}

export interface MeetingTask {
  what: string;
  /** Address of the person who takes care of it. */
  who: string;
  /** Until when, as 2027-01-15, or empty. */
  until: string;
}

export interface MeetingWithDelivery extends TeamMeeting {
  delivery: Record<string, Delivery>;
  remindedAt: string | null;
}

export interface MeetingForm {
  title: string;
  purpose: string;
  agenda: string;
  /** Indian time, as a date and time input writes it: 2027-01-09T19:00 */
  start: string;
  minutes: number;
  meetLink: string;
  recipients: string[];
  accessNote: boolean;
  attachment: MeetingFile | null;
}

/** The clean address of a Google Meet room, or null. Also finds it in the text that Google copies with "Copy joining info". */
export function meetRoom(text: string): string | null {
  const code = /(?:^|[\s/])meet\.google\.com\/([a-z]{3}-[a-z]{4}-[a-z]{3})(?![a-z0-9-])/i.exec(text)?.[1];
  return code ? `https://meet.google.com/${code.toLowerCase()}` : null;
}

export const agendaTopics = (agenda: string): string[] => agenda.split("\n").map((line) => line.replace(/^\s*(?:[-•*]|\d+[.)])\s*/, "").trim()).filter(Boolean);

const known = new Set(TEAM_ADDRESSES.map((person) => person.email));
const formSchema = z.object({
  title: z.string().trim().min(3, "Enter a title for the meeting.").max(120, "The title is too long."),
  purpose: z.string().trim().min(5, "Write what the meeting is about.").max(600, "The description is too long."),
  agenda: z.string().trim().max(1500, "The list of topics is too long."),
  start: z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/, "Choose the date and the start time."),
  minutes: z.number().int().min(15, "Choose how long the meeting takes.").max(480, "Choose how long the meeting takes."),
  meetLink: z.string().trim().max(1000, "Paste only the Google Meet link."),
  recipients: z.array(z.string().trim().toLowerCase()).max(50),
  accessNote: z.boolean(),
  attachment: z.object({ path: z.string().regex(/^team-documents\/[0-9a-f-]{36}\.pdf$/), name: z.string().trim().min(1).max(120) }).nullable(),
});

const notesSchema = z.object({
  decisions: z.string().trim().max(4000, "The decisions are too long."),
  tasks: z.array(z.object({
    what: z.string().trim().min(3, "Write what has to be done.").max(300, "One of the tasks is too long."),
    who: z.string().trim().toLowerCase(),
    until: z.string().regex(/^(\d{4}-\d{2}-\d{2})?$/, "Choose a date for the task."),
  })).max(40, "These are too many tasks for one meeting."),
});

/** The notes of a meeting, or the first thing that is missing. */
export function readMeetingNotes(form: unknown): { notes: Pick<TeamMeeting, "decisions" | "tasks">; error: null } | { notes: null; error: string } {
  const parsed = notesSchema.safeParse(form);
  if (!parsed.success) return { notes: null, error: parsed.error.issues[0]?.message ?? "Please check the notes." };
  if (!parsed.data.decisions && !parsed.data.tasks.length) return { notes: null, error: "Write at least one decision or one task." };
  if (parsed.data.tasks.some((task) => !known.has(task.who))) return { notes: null, error: "Choose a person for every task." };
  return { notes: parsed.data, error: null };
}

export type MeetingValues = Pick<TeamMeeting, "title" | "purpose" | "agenda" | "startsAt" | "endsAt" | "meetLink" | "recipients" | "accessNote" | "attachment">;

/** The values to store, or the first thing that is missing. A draft may still be without the link. */
export function readMeetingForm(form: unknown, now = Date.now()): { values: MeetingValues; error: null } | { values: null; error: string } {
  const parsed = formSchema.safeParse(form);
  if (!parsed.success) return { values: null, error: parsed.error.issues[0]?.message ?? "Please check the form." };
  const { title, purpose, agenda, start, minutes, accessNote, attachment } = parsed.data;
  const begins = fromIstInput(start);
  if (Number.isNaN(begins)) return { values: null, error: "Choose the date and the start time." };
  if (begins <= now) return { values: null, error: "This time is already over. Choose a date and time in the future." };
  const meetLink = parsed.data.meetLink ? meetRoom(parsed.data.meetLink) : null;
  if (parsed.data.meetLink && !meetLink) return { values: null, error: "This is not a Google Meet link. It looks like https://meet.google.com/abc-defg-hij." };
  const recipients = [...new Set(parsed.data.recipients)];
  if (!recipients.length) return { values: null, error: "Choose at least one person." };
  if (recipients.some((email) => !known.has(email))) return { values: null, error: "One of the addresses does not belong to the team any more. Please reload the page." };
  return { values: { title, purpose, agenda, startsAt: new Date(begins).toISOString(), endsAt: new Date(begins + minutes * 60_000).toISOString(), meetLink, recipients, accessNote, attachment }, error: null };
}

const monthOf = (at: string | number) => new Intl.DateTimeFormat("en-IN", { month: "long", year: "numeric", timeZone: "Asia/Kolkata" }).format(new Date(at));

/** This month and the next one, with the number of meetings that are planned or have taken place. */
export function monthPlan(meetings: Pick<TeamMeeting, "startsAt" | "status">[], now: number): { month: string; planned: number }[] {
  const [year, month] = new Date(now + 330 * 60_000).toISOString().split("-").map(Number);
  return [monthOf(now), monthOf(Date.UTC(year, month, 15))].map((name) => ({
    month: name,
    planned: meetings.filter((meeting) => meeting.status !== "cancelled" && monthOf(meeting.startsAt) === name).length,
  }));
}
