import { emailConfiguration } from "@/lib/notifications/config";
import { escapeHtml, htmlDetails } from "@/lib/notifications/templates";
import { renderMerakiEditorialEmail } from "@/lib/notifications/template-meraki";
import { formatEventDate, formatEventTime } from "@/lib/format";
import { agendaTopics, meetRoom } from "@/lib/team/meeting-rules";

/** The four emails about a team meeting, in the design that every CSC email has. */
const KINDS = {
  TeamMeetingInvitation: { subject: "Team Meeting", heading: "Team Meeting Invitation", intro: "You are invited to an online meeting of the Coimbatore Startup Community team. The details are below. Please join on time." },
  TeamMeetingUpdated: { subject: "Changed: Team Meeting", heading: "Team Meeting Changed", intro: "The details of our team meeting have changed. Please use the details below. If the earlier meeting is in your calendar, please remove it there." },
  TeamMeetingReminder: { subject: "Reminder: Team Meeting", heading: "Team Meeting Reminder", intro: "This is a reminder of our team meeting. We look forward to seeing you there." },
  TeamMeetingCancelled: { subject: "Cancelled: Team Meeting", heading: "Team Meeting Cancelled", intro: "This team meeting will not take place. You do not need to do anything. If it is in your calendar, please remove it there." },
} as const;

export type TeamMeetingTemplate = keyof typeof KINDS;
export const isTeamMeetingTemplate = (key: string): key is TeamMeetingTemplate => Object.hasOwn(KINDS, key);

export interface TeamMeetingPayload {
  meetingId: string;
  revision: number;
  name: string;
  title: string;
  purpose: string;
  agenda: string;
  startsAt: string;
  endsAt: string;
  meetLink: string;
  previousStartsAt?: string;
}

/** Google Calendar and files both write moments like this: 20270109T133000Z */
const stamp = (iso: string) => new Date(iso).toISOString().replace(/[-:]|\.\d{3}/g, "");
const when = (start: string, end: string) => ({ date: formatEventDate(start), time: `${formatEventTime(start)} to ${formatEventTime(end)} (Indian time)` });
const notes = (meeting: TeamMeetingPayload) => [meeting.purpose, ...agendaTopics(meeting.agenda).map((topic) => `- ${topic}`), "", `Join: ${meeting.meetLink}`].join("\n");

export function googleCalendarLink(meeting: TeamMeetingPayload): string {
  const query = new URLSearchParams({ action: "TEMPLATE", text: meeting.title, dates: `${stamp(meeting.startsAt)}/${stamp(meeting.endsAt)}`, details: notes(meeting), location: meeting.meetLink });
  return `https://calendar.google.com/calendar/render?${query}`;
}

/** A calendar file for Outlook, Apple Calendar and phones. The same UID with a higher SEQUENCE replaces the older entry. */
export function calendarFile(meeting: TeamMeetingPayload, now = new Date()): { filename: string; content: Buffer; contentType: string } {
  const text = (value: string) => value.replace(/\\/g, "\\\\").replace(/\r?\n/g, "\\n").replace(/([,;])/g, "\\$1");
  // A line may have 75 bytes at most. Longer ones continue in the next line after a space.
  const fold = (line: string) => {
    const parts: string[] = [];
    let part = "";
    for (const letter of line) {
      if (Buffer.byteLength(part + letter) > 73) { parts.push(part); part = ""; }
      part += letter;
    }
    return [...parts, part].join("\r\n ");
  };
  const lines = [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Coimbatore Startup Community//Team Meetings//EN", "CALSCALE:GREGORIAN", "METHOD:PUBLISH",
    "BEGIN:VEVENT",
    `UID:team-meeting-${meeting.meetingId}@csc.logicintelligencetechnologies.in`,
    `SEQUENCE:${meeting.revision}`,
    `DTSTAMP:${stamp(now.toISOString())}`,
    `DTSTART:${stamp(meeting.startsAt)}`,
    `DTEND:${stamp(meeting.endsAt)}`,
    `SUMMARY:${text(meeting.title)}`,
    `DESCRIPTION:${text(notes(meeting))}`,
    `LOCATION:${text(meeting.meetLink)}`,
    `URL:${meeting.meetLink}`,
    "STATUS:CONFIRMED",
    "BEGIN:VALARM", "ACTION:DISPLAY", `DESCRIPTION:${text(meeting.title)}`, "TRIGGER:-PT15M", "END:VALARM",
    "END:VEVENT", "END:VCALENDAR",
  ];
  return { filename: "team-meeting.ics", content: Buffer.from(`${lines.map(fold).join("\r\n")}\r\n`), contentType: "text/calendar; charset=utf-8; method=PUBLISH" };
}

/** Reads the stored details. A payload without a real date or room is refused, so no half-empty email goes out. */
export function meetingPayload(payload: Record<string, unknown>): TeamMeetingPayload {
  const text = (key: string) => (typeof payload[key] === "string" ? (payload[key] as string).trim() : "");
  const meetLink = meetRoom(text("meetLink"));
  if (!meetLink || !text("title") || Number.isNaN(Date.parse(text("startsAt"))) || Number.isNaN(Date.parse(text("endsAt")))) throw new Error("TEAM_MEETING_DETAILS_INCOMPLETE");
  return {
    meetingId: text("meetingId"), revision: Number(payload.revision) || 0, name: text("name"), title: text("title"), purpose: text("purpose"), agenda: text("agenda"),
    startsAt: text("startsAt"), endsAt: text("endsAt"), meetLink, ...(text("previousStartsAt") ? { previousStartsAt: text("previousStartsAt") } : {}),
  };
}

const button = (href: string, label: string, style: string) => `<a href="${escapeHtml(href)}" style="display:inline-block;padding:12px 24px;margin:4px;border-radius:999px;font-size:13px;font-weight:800;text-decoration:none;${style}">${label}</a>`;

export function renderTeamMeetingEmail(key: TeamMeetingTemplate, payload: Record<string, unknown>) {
  const config = emailConfiguration();
  const kind = KINDS[key];
  const meeting = meetingPayload(payload);
  const cancelled = key === "TeamMeetingCancelled";
  const { date, time } = when(meeting.startsAt, meeting.endsAt);
  const topics = cancelled ? [] : agendaTopics(meeting.agenda);
  const greeting = meeting.name ? `Hello ${meeting.name},` : "Hello,";
  const rows: [string, string][] = [["Meeting", meeting.title]];
  if (meeting.previousStartsAt) rows.push(["Earlier date", `${formatEventDate(meeting.previousStartsAt)}, ${formatEventTime(meeting.previousStartsAt)}`]);
  rows.push([meeting.previousStartsAt ? "New date" : "Date", date], [meeting.previousStartsAt ? "New time" : "Time", time]);
  if (!cancelled) rows.push(["About", meeting.purpose], ["Google Meet", meeting.meetLink]);

  const topicsBox = topics.length ? `
    <div style="margin:0 0 22px;padding:18px 20px;background:#FFFFFF;border:1px solid #E2E8F0;border-radius:16px;text-align:left;box-sizing:border-box;">
      <p style="margin:0 0 10px;font-family:'Courier New',ui-monospace,monospace;font-size:10px;font-weight:800;letter-spacing:0.08em;text-transform:uppercase;color:#64748B;">✦ WHAT WE WILL TALK ABOUT</p>
      <ol style="margin:0;padding-left:20px;color:#334155;font-size:13px;line-height:22px;">${topics.map((topic) => `<li style="margin:0 0 4px;">${escapeHtml(topic)}</li>`).join("")}</ol>
    </div>` : "";
  const buttons = cancelled ? "" : `
    <div style="margin:0 auto 22px;text-align:center;">
      ${button(meeting.meetLink, "Join with Google Meet &rarr;", "background:#0D9488;color:#FFFFFF;")}
      ${key === "TeamMeetingReminder" ? "" : button(googleCalendarLink(meeting), "Add to Google Calendar", "background:#FFFFFF;color:#0F766E;border:1px solid #0D9488;")}
    </div>`;

  const html = renderMerakiEditorialEmail({
    base: config.base,
    support: config.support,
    badgeText: "CSC TEAM MEETING",
    headline: kind.heading,
    headlineItalic: `${date}, ${formatEventTime(meeting.startsAt)}`,
    greeting,
    body: kind.intro,
    customMarkup: htmlDetails(rows, "MEETING DETAILS") + topicsBox + buttons,
    buttonText: cancelled ? "Open the Team Meetings page" : "Join with Google Meet",
    buttonUrl: cancelled ? `${config.base}/admin/team-meetings` : meeting.meetLink,
  });
  const text = [
    kind.heading, greeting, kind.intro, rows.map(([label, value]) => `${label}: ${value}`).join("\n"),
    ...(topics.length ? [`What we will talk about:\n${topics.map((topic, index) => `${index + 1}. ${topic}`).join("\n")}`] : []),
    ...(cancelled ? [] : [`Join with Google Meet: ${meeting.meetLink}`]),
    `Questions? ${config.support}\nWebsite: ${config.base}`,
    "CSC Circle, Coimbatore Startup Community\nCoimbatore, Tamil Nadu",
  ].join("\n\n");
  return { subject: `${kind.subject} on ${date}, ${formatEventTime(meeting.startsAt)}: ${meeting.title}`.slice(0, 170), html, text };
}
