import { z } from "zod";
import { recordActivity, reservedAccess } from "@/lib/admin/reserved-access";
import { authResponse, isSafeOrigin, readAuthBody } from "@/lib/auth/http";
import { scheduleNotificationDelivery } from "@/lib/notifications/schedule";
import { rateLimit } from "@/lib/rate-limit";
import { teamAddress } from "@/lib/team/addresses";
import { renderTeamMeetingEmail } from "@/lib/team/meeting-email";
import { readMeetingForm, readMeetingNotes, type MeetingValues } from "@/lib/team/meeting-rules";
import { cancelMeeting, createMeeting, deleteMeeting, emailPayload, findMeeting, remindMeeting, retryMeeting, saveNotes, sendMeeting, sendNotes, updateMeeting, type Outcome } from "@/lib/team/meetings";

const schema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("save"), id: z.uuid().nullish(), form: z.unknown() }),
  z.object({ action: z.literal("preview"), id: z.uuid() }),
  z.object({ action: z.literal("save_notes"), id: z.uuid(), notes: z.unknown() }),
  z.object({ action: z.enum(["send", "remind", "cancel", "retry", "delete", "send_notes"]), id: z.uuid() }),
]);

const STEPS = {
  send: { run: sendMeeting, log: "team.meeting.sent" },
  remind: { run: remindMeeting, log: "team.meeting.reminded" },
  cancel: { run: cancelMeeting, log: "team.meeting.cancelled" },
  retry: { run: retryMeeting, log: "team.meeting.resent" },
  delete: { run: deleteMeeting, log: "team.meeting.deleted" },
  send_notes: { run: sendNotes, log: "team.meeting.notes_sent" },
} as const;

const UNREADABLE = "The meeting could not be loaded. Please try again.";

/** Plans the online meetings of the team and sends the emails about them. Only the Super Admin can do this. */
export async function POST(request: Request) {
  const { admin, refusal } = await reservedAccess("meetings.manage");
  if (refusal) return refusal;
  if (!isSafeOrigin(request)) return authResponse({ error: "Request origin could not be verified." }, 403);
  if (!rateLimit(`team-meetings:${admin.userId}`, 60, 60 * 60_000).allowed) return authResponse({ error: "Too many changes in a short time. Please try again later." }, 429);
  const parsed = schema.safeParse(await readAuthBody(request));
  if (!parsed.success) return authResponse({ error: "This could not be understood. Please reload the page and try again." }, 422);
  const input = parsed.data;

  try {
    if (input.action === "preview") {
      const meeting = await findMeeting(input.id);
      if (!meeting) return authResponse({ error: "This meeting no longer exists. Please reload the page." }, 404);
      if (!meeting.meetLink) return authResponse({ error: "Add the Google Meet link first. The email needs it." }, 409);
      const { subject, html } = renderTeamMeetingEmail(meeting.status === "cancelled" ? "TeamMeetingCancelled" : "TeamMeetingInvitation", { ...emailPayload(meeting, meeting.recipients[0]) });
      return authResponse({ ok: true, subject, html: html.replace(/<head>/i, '<head><base target="_blank">'), to: teamAddress(meeting.recipients[0])?.name ?? meeting.recipients[0] });
    }

    if (input.action === "save") {
      const form = readMeetingForm(input.form);
      if (form.error !== null) return authResponse({ error: form.error }, 422);
      return await save(input.id ?? null, form.values, admin);
    }

    if (input.action === "save_notes") {
      const { notes, error } = readMeetingNotes(input.notes);
      if (error !== null) return authResponse({ error }, 422);
      const saved = await saveNotes(input.id, notes);
      return saved.ok ? authResponse({ ok: true }) : authResponse({ error: saved.error }, saved.status);
    }

    const { run, log } = STEPS[input.action];
    const result: Outcome<{ title: string; emails?: number }> = await run(input.id);
    if (!result.ok) return authResponse({ error: result.error }, result.status);
    await recordActivity(admin, log, { type: "team_meeting", id: input.id }, { title: result.title, ...(result.emails === undefined ? {} : { emails: result.emails }) });
    if (result.emails) scheduleNotificationDelivery();
    return authResponse({ ...result });
  } catch (error) {
    console.error("[team-meetings]", input.action, error instanceof Error ? error.message : "unknown error");
    return authResponse({ error: UNREADABLE }, 503);
  }
}

async function save(id: string | null, values: MeetingValues, admin: NonNullable<Awaited<ReturnType<typeof reservedAccess>>["admin"]>) {
  if (!id) {
    const created = await createMeeting(values, admin.userId);
    if (!created.ok) return authResponse({ error: created.error }, created.status);
    await recordActivity(admin, "team.meeting.planned", { type: "team_meeting", id: created.id }, { title: values.title });
    return authResponse({ ok: true, id: created.id, emails: 0 }, 201);
  }
  const saved = await updateMeeting(id, values);
  if (!saved.ok) return authResponse({ error: saved.error }, saved.status);
  if (saved.emails) {
    await recordActivity(admin, "team.meeting.updated", { type: "team_meeting", id }, { title: values.title, emails: saved.emails });
    scheduleNotificationDelivery();
  }
  return authResponse({ ok: true, id, emails: saved.emails });
}
