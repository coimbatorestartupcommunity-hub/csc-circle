import "server-only";

import { createHash } from "node:crypto";
import type { LooseClient } from "@/lib/finance/finance-settings";
import { createAdminClient } from "@/lib/supabase/admin";
import { read, readAll } from "@/lib/supabase/read";
import { teamAddress } from "@/lib/team/addresses";
import type { TeamMeetingPayload, TeamMeetingTemplate } from "@/lib/team/meeting-email";
import type { Delivery, MeetingTask, MeetingValues, MeetingWithDelivery, TeamMeeting } from "@/lib/team/meeting-rules";

/**
 * Planning and announcing the online meetings of the team. The emails are placed in the notification queue, which sends
 * them through Resend, tries again after a failure and stores what became of each one.
 */
const RECORD = "team_meetings";
const db = () => createAdminClient() as unknown as LooseClient;

interface Row {
  id: string; title: string; purpose: string; agenda: string; starts_at: string; ends_at: string; meet_link: string | null;
  recipients: string[]; status: TeamMeeting["status"]; revision: number; access_note: boolean; attachment_path: string | null; attachment_name: string | null;
  decisions: string; tasks: MeetingTask[]; notes_sent_at: string | null;
}
const COLUMNS = "id,title,purpose,agenda,starts_at,ends_at,meet_link,recipients,status,revision,access_note,attachment_path,attachment_name,decisions,tasks,notes_sent_at";
const fromRow = (row: Row): TeamMeeting => ({ id: row.id, title: row.title, purpose: row.purpose, agenda: row.agenda, startsAt: row.starts_at, endsAt: row.ends_at, meetLink: row.meet_link, recipients: row.recipients, status: row.status, revision: row.revision, accessNote: row.access_note, attachment: row.attachment_path ? { path: row.attachment_path, name: row.attachment_name ?? "Document.pdf" } : null, decisions: row.decisions, tasks: row.tasks, notesSentAt: row.notes_sent_at });
const toRow = (values: MeetingValues) => ({ title: values.title, purpose: values.purpose, agenda: values.agenda, starts_at: values.startsAt, ends_at: values.endsAt, meet_link: values.meetLink, recipients: values.recipients, access_note: values.accessNote, attachment_path: values.attachment?.path ?? null, attachment_name: values.attachment?.name ?? null });

export type Outcome<T = object> = ({ ok: true } & T) | { ok: false; status: number; error: string };
const refuse = (status: number, error: string) => ({ ok: false, status, error }) as const;
const NOT_SAVED = "The meeting could not be saved. Please try again.";
const NOT_SENT = "The emails could not be prepared, so nothing was sent. Please try again.";
const CHANGED = "This meeting was changed in the meantime. Please reload the page.";

export async function findMeeting(id: string): Promise<TeamMeeting | null> {
  const row = (await read(db().from(RECORD).select(COLUMNS).eq("id", id).maybeSingle())) as Row | null;
  return row ? fromRow(row) : null;
}

interface Email { id: string; related_record_id: string; recipient: string; status: string; type: string; last_error: string | null; delivered_at: string | null; created_at: string }
function deliveryOf(email: Email): Delivery {
  if (email.last_error === "EMAIL_BOUNCED") return "returned";
  if (["failed", "failed_permanent"].includes(email.status)) return "failed";
  if (email.status === "sent") return email.delivered_at ? "delivered" : "sent";
  return "waiting";
}

/** The newest meetings with the state of the last email to each person. `viewer` limits the list to meetings that this address is invited to. */
export async function listMeetings(viewer?: string): Promise<MeetingWithDelivery[]> {
  let query = db().from(RECORD).select(COLUMNS).order("starts_at", { ascending: false }).limit(36);
  if (viewer !== undefined) query = query.neq("status", "draft").contains("recipients", [viewer.toLowerCase()]);
  const meetings = ((await read(query)) as Row[]).map(fromRow);
  if (!meetings.length) return [];
  const emails = await readAll<Email>((from, to) => db().from("notifications").select("id,related_record_id,recipient,status,type,last_error,delivered_at,created_at")
    .eq("related_record_type", RECORD).in("related_record_id", meetings.map((meeting) => meeting.id)).neq("status", "superseded")
    .order("created_at", { ascending: true }).order("id", { ascending: true }).range(from, to));
  return meetings.map((meeting) => {
    const own = emails.filter((email) => email.related_record_id === meeting.id);
    return {
      ...meeting,
      delivery: Object.fromEntries(own.map((email) => [email.recipient, deliveryOf(email)])),
      remindedAt: own.findLast((email) => email.type === "team.meeting.reminder")?.created_at ?? null,
    };
  });
}

type Kind = "invitation" | "updated" | "reminder" | "cancelled" | "notes";
const TEMPLATES: Record<Kind, TeamMeetingTemplate> = { invitation: "TeamMeetingInvitation", updated: "TeamMeetingUpdated", reminder: "TeamMeetingReminder", cancelled: "TeamMeetingCancelled", notes: "TeamMeetingNotes" };

export function emailPayload(meeting: TeamMeeting, email: string, more: Partial<TeamMeetingPayload> = {}): TeamMeetingPayload {
  return {
    meetingId: meeting.id, revision: meeting.revision, name: teamAddress(email)?.name ?? "", title: meeting.title, purpose: meeting.purpose, agenda: meeting.agenda,
    startsAt: meeting.startsAt, endsAt: meeting.endsAt, meetLink: meeting.meetLink ?? "", ...(meeting.accessNote ? { accessFor: email } : {}),
    ...(meeting.attachment ? { attachmentPath: meeting.attachment.path, attachmentName: meeting.attachment.name } : {}), ...more,
  };
}

const emailRow = (meeting: TeamMeeting, kind: Kind, email: string, round = "", more?: Partial<TeamMeetingPayload>) => ({
  type: `team.meeting.${kind}`, channel: "email", audience: "member", status: "queued", recipient: email, template_key: TEMPLATES[kind],
  related_record_type: RECORD, related_record_id: meeting.id, payload: emailPayload(meeting, email, more),
  // The database refuses a second row with the same key, so nobody gets the same email twice.
  dedupe_key: `team.meeting:${meeting.id}:${meeting.revision}:${kind}${round}:${email}`,
});

/** All emails are stored together or not at all. */
async function queue(rows: ReturnType<typeof emailRow>[]): Promise<"queued" | "already" | "failed"> {
  if (!rows.length) return "queued";
  const { error } = await db().from("notifications").insert(rows);
  if (!error) return "queued";
  if (error.code === "23505") return "already";
  console.error("[team-meetings] emails not queued:", error.message);
  return "failed";
}

/** Changes a meeting only if nobody else changed it since it was read. */
async function change(meeting: TeamMeeting, patch: Record<string, unknown>): Promise<boolean> {
  const { data, error } = await db().from(RECORD).update({ ...patch, updated_at: new Date().toISOString() })
    .eq("id", meeting.id).eq("status", meeting.status).eq("revision", meeting.revision).select("id").maybeSingle();
  if (error) console.error("[team-meetings] not changed:", error.message);
  return Boolean(data);
}

export async function createMeeting(values: MeetingValues, userId: string): Promise<Outcome<{ id: string }>> {
  const { data, error } = await db().from(RECORD).insert({ ...toRow(values), created_by: userId }).select("id").single();
  if (error || !data) {
    console.error("[team-meetings] not created:", error?.message);
    return refuse(503, NOT_SAVED);
  }
  return { ok: true, id: data.id as string };
}

/** Saves a draft, or changes a meeting that was already announced and tells everybody about it. */
export async function updateMeeting(id: string, values: MeetingValues, now = Date.now()): Promise<Outcome<{ emails: number }>> {
  const meeting = await findMeeting(id);
  if (!meeting) return refuse(404, "This meeting no longer exists. Please reload the page.");
  if (meeting.status === "draft") return (await change(meeting, toRow(values))) ? { ok: true, emails: 0 } : refuse(409, CHANGED);
  if (meeting.status === "cancelled") return refuse(409, "This meeting is cancelled. Use its details for a new one instead.");
  if (Date.parse(meeting.endsAt) <= now) return refuse(409, "This meeting is over, so it can't be changed.");
  if (!values.meetLink) return refuse(422, "Paste the Google Meet link. Everybody needs it to join.");
  if (meeting.recipients.some((email) => !values.recipients.includes(email))) return refuse(422, "People who are already invited stay on the list. Please select them again.");

  const time = (iso: string) => Date.parse(iso);
  const moved = time(values.startsAt) !== time(meeting.startsAt);
  const detailsChanged = moved || time(values.endsAt) !== time(meeting.endsAt) || (["title", "purpose", "agenda", "meetLink", "accessNote"] as const).some((key) => values[key] !== meeting[key]) || values.attachment?.path !== meeting.attachment?.path;
  const added = values.recipients.filter((email) => !meeting.recipients.includes(email));
  if (!detailsChanged && !added.length) return refuse(409, "Nothing was changed, so no email was sent.");

  // With the same details, the invitations that are still on their way stay valid.
  const next: TeamMeeting = { ...meeting, ...values, revision: meeting.revision + (detailsChanged ? 1 : 0) };
  if (!(await change(meeting, { ...toRow(values), revision: next.revision }))) return refuse(409, CHANGED);
  const rows = [
    ...(detailsChanged ? meeting.recipients.map((email) => emailRow(next, "updated", email, "", moved ? { previousStartsAt: meeting.startsAt } : undefined)) : []),
    ...added.map((email) => emailRow(next, "invitation", email)),
  ];
  if ((await queue(rows)) === "failed") {
    await change(next, { ...toRow({ ...meeting }), revision: meeting.revision });
    return refuse(503, NOT_SENT);
  }
  return { ok: true, emails: rows.length };
}

/** Sends the invitation of a draft to everybody on its list. A second click finds no draft any more. */
export async function sendMeeting(id: string, now = Date.now()): Promise<Outcome<{ emails: number; title: string }>> {
  const meeting = await findMeeting(id);
  if (!meeting) return refuse(404, "This meeting no longer exists. Please reload the page.");
  if (meeting.status !== "draft") return refuse(409, "The invitation was already sent. Please reload the page.");
  if (!meeting.meetLink) return refuse(422, "Add the Google Meet link first. Everybody needs it to join.");
  if (Date.parse(meeting.startsAt) <= now) return refuse(409, "The start time is already over. Choose a new date and time first.");
  if (!(await change(meeting, { status: "sent" }))) return refuse(409, CHANGED);
  const sent: TeamMeeting = { ...meeting, status: "sent" };
  if ((await queue(meeting.recipients.map((email) => emailRow(sent, "invitation", email)))) === "failed") {
    await change(sent, { status: "draft" });
    return refuse(503, NOT_SENT);
  }
  return { ok: true, emails: meeting.recipients.length, title: meeting.title };
}

/** At most one reminder a day, so a second click does not send it again. */
export async function remindMeeting(id: string, now = Date.now()): Promise<Outcome<{ emails: number; title: string }>> {
  const meeting = await findMeeting(id);
  if (!meeting || meeting.status !== "sent") return refuse(409, "Only a meeting with a sent invitation can have a reminder.");
  if (Date.parse(meeting.endsAt) <= now) return refuse(409, "This meeting is already over.");
  const day = new Date(now + 330 * 60_000).toISOString().slice(0, 10);
  const result = await queue(meeting.recipients.map((email) => emailRow(meeting, "reminder", email, `-${day}`)));
  if (result === "already") return refuse(409, "The reminder for today was already sent.");
  return result === "failed" ? refuse(503, NOT_SENT) : { ok: true, emails: meeting.recipients.length, title: meeting.title };
}

export async function cancelMeeting(id: string, now = Date.now()): Promise<Outcome<{ emails: number; title: string }>> {
  const meeting = await findMeeting(id);
  if (!meeting || meeting.status !== "sent") return refuse(409, "Only a meeting with a sent invitation can be cancelled.");
  if (Date.parse(meeting.endsAt) <= now) return refuse(409, "This meeting is already over.");
  const cancelled: TeamMeeting = { ...meeting, status: "cancelled", revision: meeting.revision + 1 };
  if (!(await change(meeting, { status: "cancelled", revision: cancelled.revision }))) return refuse(409, CHANGED);
  if ((await queue(meeting.recipients.map((email) => emailRow(cancelled, "cancelled", email)))) === "failed") {
    await change(cancelled, { status: "sent", revision: meeting.revision });
    return refuse(503, NOT_SENT);
  }
  return { ok: true, emails: meeting.recipients.length, title: meeting.title };
}

/** Only a draft can be deleted: nobody was told about it. */
export async function deleteMeeting(id: string): Promise<Outcome<{ title: string }>> {
  const { data, error } = await db().from(RECORD).delete().eq("id", id).eq("status", "draft").select("title").maybeSingle();
  if (error) return refuse(503, "The draft could not be deleted. Please try again.");
  return data ? { ok: true, title: data.title as string } : refuse(409, "Only a draft can be deleted. Please reload the page.");
}

/** Sends the last email again to everybody who did not get it. */
export async function retryMeeting(id: string): Promise<Outcome<{ emails: number; title: string }>> {
  const meeting = await findMeeting(id);
  if (!meeting || meeting.status === "draft") return refuse(409, "Nothing was sent for this meeting yet.");
  const emails = (await read(db().from("notifications").select("id,related_record_id,recipient,status,type,last_error,delivered_at,created_at,payload")
    .eq("related_record_type", RECORD).eq("related_record_id", id).neq("status", "superseded").order("created_at", { ascending: true }))) as (Email & { payload: Partial<TeamMeetingPayload> | null })[];
  const last = [...new Map(emails.map((email) => [email.recipient, email])).values()].filter((email) => ["failed", "returned"].includes(deliveryOf(email)));
  if (!last.length) return refuse(409, "Every email of this meeting was sent.");
  const rows = last.map((email) => emailRow(meeting, email.type.split(".").at(-1) as Kind, email.recipient, `-again-${email.id.slice(0, 8)}`, email.payload ?? undefined));
  const result = await queue(rows);
  return result === "queued" ? { ok: true, emails: rows.length, title: meeting.title } : refuse(result === "already" ? 409 : 503, result === "already" ? "These emails are already on their way." : NOT_SENT);
}

/** Keeps what was decided and who does what. Nothing is sent. */
export async function saveNotes(id: string, notes: Pick<TeamMeeting, "decisions" | "tasks">, now = Date.now()): Promise<Outcome<{ title: string }>> {
  const meeting = await findMeeting(id);
  if (!meeting || meeting.status !== "sent") return refuse(409, "Notes belong to a meeting that was announced.");
  if (Date.parse(meeting.startsAt) > now) return refuse(409, "The meeting has not started yet.");
  return (await change(meeting, notes)) ? { ok: true, title: meeting.title } : refuse(409, CHANGED);
}

/** Sends the saved notes to everybody who was invited. After a correction they can be sent again. */
export async function sendNotes(id: string, now = Date.now()): Promise<Outcome<{ emails: number; title: string }>> {
  const meeting = await findMeeting(id);
  if (!meeting || meeting.status !== "sent") return refuse(409, "Notes belong to a meeting that was announced.");
  if (!meeting.decisions && !meeting.tasks.length) return refuse(409, "Save the notes first.");
  // The same notes are sent once. Changed notes have another fingerprint, so they can go out again.
  const version = createHash("sha256").update(JSON.stringify([meeting.decisions, meeting.tasks])).digest("hex").slice(0, 10);
  const result = await queue(meeting.recipients.map((email) => emailRow(meeting, "notes", email, `-${version}`, { decisions: meeting.decisions, tasks: meeting.tasks, email })));
  if (result === "already") return refuse(409, "These notes were already sent. Change them first if something is missing.");
  if (result === "failed") return refuse(503, NOT_SENT);
  await change(meeting, { notes_sent_at: new Date(now).toISOString() });
  return { ok: true, emails: meeting.recipients.length, title: meeting.title };
}

/** Whether an email that waits in the queue is still true. An older version of the details is not sent any more. */
export async function meetingEmailIsCurrent(id: string, key: TeamMeetingTemplate, payload: unknown): Promise<boolean> {
  const meeting = await findMeeting(id);
  if (!meeting || meeting.revision !== (payload as { revision?: unknown } | null)?.revision) return false;
  if (key === "TeamMeetingCancelled") return meeting.status === "cancelled";
  if (key === "TeamMeetingNotes") return meeting.status === "sent";
  return meeting.status === "sent" && Date.parse(meeting.endsAt) > Date.now();
}
