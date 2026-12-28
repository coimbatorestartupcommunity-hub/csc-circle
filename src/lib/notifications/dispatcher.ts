import "server-only";
import { createHash, randomUUID } from "node:crypto";
import { createSubmissionClient } from "@/lib/supabase/submissions";
import { emailConfiguration, validEmail } from "@/lib/notifications/config";
import { isTemplateKey, renderNotification } from "@/lib/notifications/templates";
import { sendCommunityEmail, usesResend } from "@/lib/notifications/email";
import { classifyEmailFailure } from "@/lib/notifications/failures";
import QRCode from "qrcode";
import { buildEventPassQrPayload, PASS_QR_STYLE } from "@/lib/member/qr";
import { formatEventRange } from "@/lib/format";
import { chooseNotificationRecipient } from "@/lib/notifications/recipients";
import { enqueueWhatsAppNotification } from "@/lib/notifications/whatsapp-outbox";
import { buildEventCancelledMessage, buildEventReminderMessage, buildEventReviewMessage, buildEventUpdatedMessage, buildRegistrationConfirmedMessage } from "@/lib/notifications/whatsapp-event-messages";
import { buildPayerAttachments } from "@/lib/finance/payer-documents";
import type { Database } from "@/lib/supabase/database.types";
import { DatabaseReadError, read } from "@/lib/supabase/read";
import { calendarFile, isTeamMeetingTemplate, meetingPayload, renderTeamMeetingEmail } from "@/lib/team/meeting-email";
import { meetingEmailIsCurrent } from "@/lib/team/meetings";
import { meetingFile } from "@/lib/team/meeting-files";

/** Emails that are also sent on WhatsApp. Login codes and collaboration pages have their own senders. */
const WHATSAPP_TEMPLATES = new Set(["MembershipApproved", "EventConfirmed", "EventReminder", "EventReviewRequest", "EventUpdated", "EventCancelled"]);
type Job = Database["public"]["Tables"]["notifications"]["Row"];
type Service = NonNullable<ReturnType<typeof createSubmissionClient>>;
/** Whether the news is still true. Throws when that cannot be read: an email that is due must not be dropped as outdated. */
async function isCurrent(sb: Service, job: Job) {
  const key = job.template_key ?? "";
  const id = job.related_record_id;
  if (!id) return true;
  if (isTeamMeetingTemplate(key)) return meetingEmailIsCurrent(id, key, job.payload);
  if (key === "FirstLoginWelcome") {
    if (!job.recipient_user_id) return false;
    const data = await read(sb.rpc("csc_notification_recipient", { member: job.recipient_user_id }));
    return Boolean(data);
  }
  if (key === "EventPublishedBroadcast") {
    const data = await read(sb.from("events").select("status").eq("id", id).maybeSingle());
    return data?.status === "published";
  }
  if (job.template_key === "MembershipApproved") {
    const data = await read(sb.from("memberships").select("status,expires_at").eq("id", id).maybeSingle());
    return data?.status === "active" && (!data.expires_at || Date.parse(data.expires_at)>Date.now());
  }
  if (job.template_key === "StartupApproved") {
    const data = await read(sb.from("directory_startups").select("status").eq("id", id).maybeSingle());
    return data?.status === "published";
  }
  if (job.related_record_type === "event_registrations" && ["EventRSVPReceived", "EventRSVPAdminAlert", "EventConfirmed", "EventWaitlisted", "EventReminder", "EventUpdated", "EventCancelled"].includes(key)) {
    const r = await read(sb.from("event_registrations").select("status,event_id,payment").eq("id", id).maybeSingle());
    if (!r) return false;
    const e = await read(sb.from("events").select("status,starts_at,ends_at,cancelled_at,admission").eq("id", r.event_id).maybeSingle());
    if (!e) return false;
    if (key === "EventRSVPReceived" || key === "EventRSVPAdminAlert") return true;
    if (key === "EventCancelled") return r.status === "cancelled" || Boolean(e.cancelled_at);
    // An event that is hidden from the website still takes place for everybody who has a pass.
    const takesPlace = ["published", "archived"].includes(e.status) && !e.cancelled_at;
    if (key === "EventWaitlisted") return r.status === "waitlisted" && takesPlace;
    if (key === "EventUpdated") return takesPlace && Date.parse(e.ends_at) > Date.now();
    const paid = e.admission === "free" || r.payment === "paid";
    // The pass is also sent to somebody who pays at the door after the start, together with the receipt.
    if (key === "EventConfirmed") return ["confirmed", "checked_in"].includes(r.status) && takesPlace && paid;
    return r.status === "confirmed" && takesPlace && paid && Date.parse(e.starts_at) > Date.now();
  }
  if (job.related_record_type === "membership_claims" && ["MembershipApplicationReceived", "MembershipAdminAlert", "MembershipRejected", "MembershipMoreInformation"].includes(key)) {
    const data = await read(sb.from("membership_claims").select("status").eq("id", id).maybeSingle());
    if (!data) return false;
    if (key === "MembershipRejected") return data.status === "rejected";
    // This is a durable status-change event, not a reminder. The template
    // tells the member to check the current claim status, so it remains valid
    // if the claim is still under review or has advanced through approval.
    if (key === "MembershipMoreInformation") return ["pending_verification", "approved", "active"].includes(data.status);
    return true;
  }
  if (job.related_record_type === "consultation_submissions" && key.startsWith("Consultation")) {
    const data = await read(sb.from("consultation_submissions").select("status,scheduled_at").eq("id", id).maybeSingle());
    if (!data) return false;
    const expected: Record<string, string[]> = {
      ConsultationApproved: ["approved", "scheduled"],
      ConsultationMoreInformation: ["more_info_required"],
      ConsultationScheduled: ["scheduled"],
      ConsultationCancelled: ["cancelled", "declined"],
    };
    return key === "ConsultationReceived" || key === "ConsultationAdminAlert" || (expected[key]?.includes(data.status) === true && (key !== "ConsultationScheduled" || Boolean(data.scheduled_at)));
  }
  if (job.related_record_type === "reviews" && ["CommunityReviewReceived", "ReviewAdminAlert", "ReviewModerationResult"].includes(key)) {
    const data = await read(sb.from("reviews").select("moderation").eq("id", id).maybeSingle());
    return Boolean(data) && (key !== "ReviewModerationResult" || ["approved", "rejected"].includes(data?.moderation ?? ""));
  }
  if (job.related_record_type === "directory_startups" && ["StartupSubmissionReceived", "StartupAdminAlert", "StartupApproved", "StartupStatusChanged"].includes(key)) {
    const data = await read(sb.from("directory_startups").select("status").eq("id", id).maybeSingle());
    if (!data) return false;
    if (key === "StartupApproved") return data.status === "published";
    if (key === "StartupSubmissionReceived" || key === "StartupAdminAlert") return true;
    return data.status !== "published";
  }
  if (job.related_record_type === "events" && key === "EventUpdated") {
    const data = await read(sb.from("events").select("status").eq("id", id).maybeSingle());
    return data?.status === "published";
  }
  if (job.related_record_type === "events" && key === "EventReviewRequest") {
    const data = await read(sb.from("events").select("cancelled_at").eq("id", id).maybeSingle());
    return Boolean(data) && !data?.cancelled_at;
  }
  if (job.related_record_type === "memberships" && ["MembershipApproved", "MembershipStatusChanged"].includes(key)) {
    const data = await read(sb.from("memberships").select("status,expires_at").eq("id", id).maybeSingle());
    if (!data) return false;
    return key === "MembershipApproved"
      ? data.status === "active" && (!data.expires_at || Date.parse(data.expires_at) > Date.now())
      : true;
  }
  return true;
}
/**
 * Event changes and cancellations go to WhatsApp only when they concern the whole event: a new date, time or venue, or the
 * event being called off. A renamed event or one person's cancelled booking is sent by email only.
 */
export function belongsOnWhatsApp(key: string, payload: Record<string, unknown>) {
  if (!WHATSAPP_TEMPLATES.has(key)) return false;
  if (key === "EventUpdated") return payload.scheduleOrVenueChanged === true && payload.confirmed === true;
  if (key === "EventCancelled") return payload.eventCancelled === true;
  return true;
}
export async function dispatchNotifications(batch = 15) {
  let c;
  try { c = emailConfiguration(); } catch { return { state: "configuration_error", claimed: 0, accepted: 0, deferred: 0 }; }
  if (!c.enabled) return { state: "disabled", claimed: 0, accepted: 0, deferred: 0 };
  const sb = createSubmissionClient();
  if (!sb) return { state: "database_configuration_error", claimed: 0, accepted: 0, deferred: 0 };
  const worker = randomUUID(); let accepted = 0; let deferred = 0; let rateLimited = false;
  const { data: jobs, error } = await sb.rpc("csc_claim_notifications", { batch: Math.min(batch,15), worker });
  if (error) return { state: "queue_unavailable", claimed: 0, accepted: 0, deferred: 0 };
  try {
    const deliver = async (job: Job, lease: string, finish: (outcome: string, code: string) => Promise<void>) => {
      if (rateLimited) { await finish("failed_retryable","EMAIL_RATE_DEFERRED"); deferred++; return; }
      if (!job.template_key || !isTemplateKey(job.template_key)) { await finish("failed_permanent","UNKNOWN_TEMPLATE"); return; }
      if (job.template_key === "ConsultationScheduled" && (!job.payload || typeof job.payload!=="object" || Array.isArray(job.payload) || !job.payload.scheduledAt)) { await finish("failed_permanent","MEETING_DETAILS_UNCONFIRMED"); return; }
      if (!await isCurrent(sb,job)) { await finish("superseded","SUPERSEDED_BUSINESS_STATE"); return; }
      let resolvedMemberEmail = "";
      let recordEmail = "";
      if (job.audience !== "admin" && job.recipient_user_id) {
        resolvedMemberEmail = (await read(sb.rpc("csc_notification_recipient", { member: job.recipient_user_id }))) ?? "";
      }
      let recipients = job.audience === "admin" ? c.admins : [chooseNotificationRecipient(resolvedMemberEmail, job.recipient)];
      const originalPayload = job.payload && typeof job.payload === "object" && !Array.isArray(job.payload) ? job.payload : {};
      let payload: Record<string, unknown> = originalPayload;
      let attachments: { filename: string; content: Buffer; contentType: string; cid?: string }[] | undefined;
      let whatsappPassToken: string | undefined;
      let whatsappPhone = "";
      let skipWhatsApp = false;
      if (["EventReminder", "EventUpdated", "EventCancelled"].includes(job.template_key) && job.related_record_type === "event_registrations" && job.related_record_id) {
        // Guests have no account, so their name, address and number come from the booking itself.
        const registration = await read(sb.from("event_registrations").select("status,event_id,attendee_name,source_email,source_parent_registration_id,paid_registration_id").eq("id", job.related_record_id).maybeSingle());
        const booking = registration?.paid_registration_id
          ? await read(sb.from("paid_event_registrations").select("full_name,email,whatsapp,member_registration_id").eq("id", registration.paid_registration_id).maybeSingle())
          : null;
        payload = {
          ...originalPayload,
          name: registration?.attendee_name?.trim() || originalPayload.name || booking?.full_name || "",
          confirmed: registration?.status === "confirmed",
        };
        if (job.template_key === "EventReminder" && registration) {
          // The date, time and place as they are now, not as they were when the reminder was planned.
          const event = await read(sb.from("events").select("title,starts_at,ends_at,venue,location").eq("id", registration.event_id).maybeSingle());
          if (event) payload = { ...payload, eventTitle: event.title, startsAt: event.starts_at, endsAt: event.ends_at, venue: event.venue ?? "", location: event.location ?? "" };
        }
        // Everybody on a booking shares the number of the person who booked, and that person gets one message.
        whatsappPhone = booking?.whatsapp ?? "";
        skipWhatsApp = Boolean(registration?.source_parent_registration_id)
          || Boolean(booking?.member_registration_id && booking.member_registration_id !== job.related_record_id);
        recipients = [chooseNotificationRecipient(resolvedMemberEmail, job.recipient, registration?.source_email, booking?.email)];
      }
      if (job.template_key === "EventConfirmed" && job.related_record_type === "event_registrations" && job.related_record_id) {
        payload = { ...originalPayload, registrationId: job.related_record_id };
        let isOwnBooking = true;
        // Without an answer the email waits. It would go out without the QR code otherwise.
        const registration = await read(sb.from("event_registrations").select("pass_token,reference,user_id,event_id,attendee_name,source,source_email,source_parent_registration_id,paid_registration_id").eq("id", job.related_record_id).maybeSingle());
        if (registration) {
          recordEmail = registration.source_email ?? "";
          const [event, profile, paidRegistration] = await Promise.all([
            read(sb.from("events").select("title,starts_at,ends_at,venue,location,format").eq("id", registration.event_id).maybeSingle()),
            // Somebody who was booked by another person has no account.
            registration.user_id ? read(sb.from("profiles").select("full_name,display_name,email,whatsapp").eq("id", registration.user_id).maybeSingle()) : null,
            registration.paid_registration_id
              ? read(sb.from("paid_event_registrations").select("email,whatsapp,member_registration_id").eq("id", registration.paid_registration_id).maybeSingle())
              : null,
          ]);
          // On a group booking the receipt goes to the person who paid, not to everybody who gets a pass.
          isOwnBooking = !paidRegistration?.member_registration_id || paidRegistration.member_registration_id === job.related_record_id;
          let importedContact: Record<string, unknown> | null = null;
          if (registration.source === "google_form_import" || registration.source_parent_registration_id) {
            const data = await read(sb.from("event_registration_import_metadata").select("metadata").eq("registration_id", registration.source_parent_registration_id ?? job.related_record_id).maybeSingle());
            importedContact = data?.metadata as Record<string, unknown> | null;
          }
          payload = {
            ...payload,
            name: registration.attendee_name?.trim() || profile?.full_name?.trim() || profile?.display_name?.trim() || String(originalPayload.name ?? "Name unavailable"),
            reference: registration.reference || String(originalPayload.reference ?? "UID pending"),
            eventTitle: event?.title || String(originalPayload.eventTitle ?? "Event"),
            startsAt: event?.starts_at ?? originalPayload.startsAt,
            endsAt: event?.ends_at ?? originalPayload.endsAt,
            venue: event?.venue ?? originalPayload.venue,
            location: event?.location ?? originalPayload.location,
            eventFormat: event?.format ?? "",
            email: registration.source_email || paidRegistration?.email || profile?.email || recipients[0] || "",
            phone: paidRegistration?.whatsapp || (typeof importedContact?.whatsapp === "string" ? importedContact.whatsapp : "") || profile?.whatsapp || "",
          };
          if (job.audience !== "admin") recipients = [chooseNotificationRecipient(resolvedMemberEmail, job.recipient, recordEmail)];
        }
        if (registration?.pass_token && /^[a-f0-9]{64}$/i.test(registration.pass_token)) {
          const cid = `csc-event-pass-${job.id}@csc`;
          whatsappPassToken = registration.pass_token;
          payload = { ...payload, eventPassQrCid: cid, reference: registration.reference };
          const qrBuffer = await QRCode.toBuffer(buildEventPassQrPayload(registration.pass_token), { ...PASS_QR_STYLE, type: "png", width: 440 });

          // The email carries the QR code. The pass itself is viewed and downloaded on the website.
          attachments = [
            {
              filename: `CSC-EventPass-QR-${registration.reference}.png`,
              content: qrBuffer,
              contentType: "image/png",
              cid,
            },
          ];
        }
        // Paid registrations also get the payer receipt and invoice as PDFs (the pass itself stays unchanged).
        if (registration?.paid_registration_id && isOwnBooking) {
          const documents = await buildPayerAttachments(sb, registration.paid_registration_id);
          if (documents.length) {
            attachments = [...(attachments ?? []), ...documents];
            payload = { ...payload, receiptAttached: true };
          }
        }
      }
      if (!recipients.length || recipients.some(r=>!validEmail(r))) { await finish("failed_permanent","INVALID_RECIPIENT"); return; }
      const message = isTeamMeetingTemplate(job.template_key) ? renderTeamMeetingEmail(job.template_key, payload) : renderNotification(job.template_key,payload);
      if (job.template_key === "TeamMeetingInvitation" || job.template_key === "TeamMeetingUpdated") {
        const meeting = meetingPayload(payload);
        attachments = [calendarFile(meeting), ...(meeting.attachmentPath ? [{ filename: meeting.attachmentName || "Document.pdf", content: await meetingFile(meeting.attachmentPath), contentType: "application/pdf" }] : [])];
      }
      let outcome = "sent", code = "";
      for (const recipient of recipients) {
        const { data: budget, error: budgetError } = await sb.rpc("csc_email_budget_available");
        if (budgetError || !budget) { outcome="failed_retryable";code="EMAIL_RATE_DEFERRED";rateLimited=true;deferred++;break; }
        const digest = createHash("sha256").update(recipient.toLowerCase()).digest("hex");
        const { data: begin, error: beginError } = await sb.rpc("csc_begin_email_delivery", { job:job.id,lease,digest });
        if (beginError) throw new Error("QUEUE_CLAIM_FAILED");
        if (!begin) {
          const { data: receipt } = await sb.from("notification_deliveries").select("status").eq("notification_id",job.id).eq("recipient_digest",digest).maybeSingle();
          if (receipt?.status !== "accepted") { outcome="failed_permanent";code="AMBIGUOUS_DELIVERY"; }
          continue;
        }
        try {
          const response = await sendCommunityEmail({ to:recipient,...message,notificationId:job.id,attachments,viaResend:usesResend(job.template_key) });
          if (!response.accepted?.some((a: unknown)=>String(a).toLowerCase()===recipient.toLowerCase())) throw { responseCode:550 };
          const recorded = await sb.rpc("csc_finish_email_delivery", { job:job.id,lease,digest,outcome:"accepted",code:"" });
          if (recorded.error) throw new Error("ACCEPTANCE_RECORD_FAILED");
          accepted++;

          // Universal WhatsApp Notification Dispatch:
          // Automatically dispatch a matching WhatsApp message to the member if phone is known.
          // Only the important ones go to WhatsApp (see WHATSAPP_TEMPLATES). Everything else is sent by email only.
          let recipientPhone =
            (typeof payload.phone === "string" && payload.phone) ||
            (typeof payload.whatsapp === "string" && payload.whatsapp) ||
            whatsappPhone ||
            "";

          let recipientName =
            (typeof payload.name === "string" && payload.name) || "";

          if ((!recipientPhone || !recipientName) && job.recipient_user_id) {
            const { data: memberProfile } = await sb
              .from("profiles")
              .select("whatsapp, full_name, display_name")
              .eq("id", job.recipient_user_id)
              .maybeSingle();

            if (memberProfile) {
              if (!recipientPhone && memberProfile.whatsapp) {
                recipientPhone = memberProfile.whatsapp;
              }
              if (!recipientName) {
                recipientName = memberProfile.full_name || memberProfile.display_name || "Founder";
              }
            }
          }

          if (recipientPhone && recipientPhone.replace(/\D/g, "").length >= 10 && job.audience !== "admin" && !skipWhatsApp && belongsOnWhatsApp(job.template_key, payload)) {
            try {
              const { getSubsystemMaintenanceConfig } = await import("@/lib/services/system-settings");
              const subsystems = await getSubsystemMaintenanceConfig();
              if (subsystems.messagingAutomations?.paused) {
                console.log("[dispatcher] WhatsApp mirror skipped: messagingAutomations subsystem is paused.");
              } else {
                let whatsappMsg: string;
                // Business-initiated messages to people who have not messaged us in the last 24 hours need an
                // approved Meta template. The sender uses the template once Meta has approved it
                // and falls back to the plain text below until then.
                let templateName: string | undefined;
                let templateVariables: string[] | undefined;
                let templateHeaderImageUrl: string | undefined;
                if (job.template_key === "MembershipApproved") {
                  templateName = "csc_membership_active";
                  templateVariables = [recipientName || "Founder"];
                  whatsappMsg = [
                    "🎉 *Your CSC Circle membership is active*",
                    "",
                    `Hello *${recipientName || "Founder"}*, your *Coimbatore Startup Community Membership ID Card* is ready.`,
                    "",
                    "🪪 *View or download your card:*",
                    "https://csc.logicintelligencetechnologies.in/profile/id-card",
                  ].join("\n");
                } else if (job.template_key === "EventConfirmed" || job.template_key === "EventReminder") {
                  // Dedicated, professional WhatsApp copy for registration confirmation and reminders.
                  const eventInput = {
                    name: recipientName,
                    eventTitle: String(payload.eventTitle || ""),
                    dateRange: payload.startsAt && payload.endsAt ? formatEventRange(String(payload.startsAt), String(payload.endsAt)) : "",
                    venue: [payload.venue, payload.location].filter((v) => typeof v === "string" && v).join(", "),
                    reference: String(payload.reference || ""),
                    email: recipient,
                    online: payload.eventFormat === "online",
                  };
                  whatsappMsg = job.template_key === "EventConfirmed"
                    ? buildRegistrationConfirmedMessage(eventInput)
                    : buildEventReminderMessage(eventInput);
                  const attendee = (eventInput.name || "").trim() || "there";
                  templateName = job.template_key === "EventConfirmed" ? "csc_event_ticket_confirmed" : "csc_event_reminder";
                  // The confirmation carries the pass QR itself: same token, same style as the email and the website.
                  if (job.template_key === "EventConfirmed" && whatsappPassToken) {
                    templateName = "csc_event_pass_qr";
                    templateHeaderImageUrl = `https://csc.logicintelligencetechnologies.in/api/pass-qr/${whatsappPassToken}.png`;
                  }
                  templateVariables = job.template_key === "EventConfirmed"
                    ? [attendee, eventInput.eventTitle || "the event", eventInput.dateRange || "See your confirmation email", eventInput.venue || "See your confirmation email", eventInput.reference || "-"]
                    : [attendee, eventInput.eventTitle || "your event", eventInput.dateRange || "soon", eventInput.venue || "the venue"];
                } else if (job.template_key === "EventUpdated" || job.template_key === "EventCancelled") {
                  const input = {
                    name: recipientName,
                    eventTitle: String(payload.eventTitle || ""),
                    dateRange: payload.startsAt && payload.endsAt ? formatEventRange(String(payload.startsAt), String(payload.endsAt)) : "",
                    venue: [payload.venue, payload.location].filter((v) => typeof v === "string" && v).join(", "),
                  };
                  const updated = job.template_key === "EventUpdated";
                  whatsappMsg = updated ? buildEventUpdatedMessage(input) : buildEventCancelledMessage(input);
                  templateName = updated ? "csc_event_update" : "csc_event_cancelled";
                  templateVariables = [input.name.trim() || "there", input.eventTitle || "your event", input.dateRange || (updated ? "See the event page" : "the published date")];
                  if (updated) templateVariables.push(input.venue || "See the event page");
                } else {
                  // EventReviewRequest: the rating request after the event.
                  const eventTitle = String(payload.eventTitle || "our event");
                  whatsappMsg = buildEventReviewMessage({ name: recipientName, eventTitle });
                  templateName = "csc_event_review";
                  templateVariables = [recipientName || "there", eventTitle];
                }

                await enqueueWhatsAppNotification({
                  recipientPhone,
                  text: whatsappMsg,
                  messageType: job.template_key || "universal_notification",
                  idempotencyKey: `wa-${job.id}-${digest.slice(0, 8)}`,
                  ...(templateName ? { templateName, templateVariables } : {}),
                  ...(templateHeaderImageUrl ? { templateHeaderImageUrl } : {}),
                });
              }
            } catch (waErr) {
              console.warn("[dispatcher] WhatsApp notification enqueue error:", waErr);
            }
          }
        } catch (error) {
          const failure = classifyEmailFailure(error);
          const recorded=await sb.rpc("csc_finish_email_delivery", {job:job.id,lease,digest,outcome:failure.outcome,code:failure.code});
          if (recorded.error) throw new Error("QUEUE_RECEIPT_UNCERTAIN");
          outcome=failure.outcome === "ambiguous" ? "failed_permanent" : failure.outcome; code=failure.code;
          if (outcome === "failed_permanent") break;
        }
        // One connection at a time; bounded bursts and persistent hourly/day caps.
        await new Promise(resolve=>setTimeout(resolve,500));
      }
      await finish(outcome,code);
    };
    for (const job of jobs ?? []) {
      const lease = job.lease_id!;
      const finish = async (outcome: string, code: string) => { const r=await sb.rpc("csc_finish_notification", { job: job.id, lease, outcome, code }); if (r.error) throw new Error("QUEUE_FINISH_FAILED"); };
      try {
        await deliver(job, lease, finish);
      } catch (error) {
        // Something the email needs could not be read. Nothing was sent yet, so it is tried again in a few minutes.
        if (!(error instanceof DatabaseReadError)) throw error;
        console.error("[dispatcher]", job.template_key, error.message);
        await finish("failed_retryable", "DATABASE_UNAVAILABLE");
        deferred++;
      }
    }
    return { state:"processed",claimed:jobs?.length ?? 0,accepted,deferred };
  } finally { await sb.rpc("csc_release_notification_dispatch",{worker}); }
}
