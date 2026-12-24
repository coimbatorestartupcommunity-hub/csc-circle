import { scheduleNotificationDelivery } from "@/lib/notifications/schedule";
import { revalidateTag } from "next/cache";
import { z } from "zod";
import { getAdminContext } from "@/lib/admin/gate";
import { createClient } from "@/lib/supabase/server";
import { authResponse, readAuthBody } from "@/lib/auth/http";
import { distributedRateLimit, clientIp } from "@/lib/rate-limit";
import { createAdminClient } from "@/lib/supabase/admin";
import { randomUUID } from "node:crypto";
import type { Permission } from "@/lib/admin/permissions";
import { recordActivity, reservedAccess } from "@/lib/admin/reserved-access";
import type { Database } from "@/lib/supabase/database.types";
import { issueImportedRegistrationPasses } from "@/lib/admin/imported-registration-pass";
const schema = z.object({ kind: z.enum(["claim", "member", "registration", "imported_registration", "manual_check_in", "resend_event_pass", "delete_registration", "review", "startup", "consultation"]), target: z.string().uuid(), decision: z.string().min(1).max(40), reason: z.string().max(1000).default("") });
const permissions: Record<string, Permission> = { claim: "members.approve", member: "members.suspend", registration: "registrations.approve", imported_registration: "registrations.approve", manual_check_in: "attendance.scan", resend_event_pass: "registrations.approve", delete_registration: "records.delete", review: "reviews.moderate", startup: "directory.manage", consultation: "consultations.manage" };
export async function POST(request: Request) {
  try {
    const ctx = await getAdminContext();
    if (ctx.mode !== "live") return authResponse({ error: "Administrator access required." }, 403);
    const rateLimitAdmin = createAdminClient();
    if (!(await distributedRateLimit(rateLimitAdmin, "admin-actions", `${ctx.userId}:${clientIp(request)}`, 30, 60_000)).allowed) return authResponse({ error: "Too many requests." }, 429);
    const parsed = schema.safeParse(await readAuthBody(request));
    if (!parsed.success) return authResponse({ error: "Invalid action." }, 422);
    if (parsed.data.kind === "delete_registration") {
      const { refusal } = await reservedAccess("records.delete");
      if (refusal) return refusal;
    } else if (!ctx.permissions.has(permissions[parsed.data.kind])) return authResponse({ error: "Permission denied." }, 403);
    if (parsed.data.kind === "manual_check_in") {
      if (parsed.data.decision !== "checked_in") return authResponse({ error: "Invalid attendance action." }, 422);
      const session = await createClient();
      const { data, error } = await session.rpc("csc_manual_check_in", { registration: parsed.data.target });
      if (error) return authResponse({ error: "Manual check-in was not recorded. Confirm your event assignment and try again." }, 409);
      const result = data && typeof data === "object" && !Array.isArray(data) ? data as Record<string, unknown> : {};
      const status = typeof result.status === "string" ? result.status : "invalid";
      if (status === "valid" || status === "already") {
        revalidateTag("registrations", "max");
        return authResponse({ ok: true, status, alreadyCheckedIn: status === "already", checkedInAt: result.checkedInAt });
      }
      const messages: Record<string, string> = {
        invalid: "The registration could not be found.",
        pending: "Only confirmed registrations can be checked in.",
        payment: "Paid registration must be fully paid before check-in.",
        revoked: "This attendee or event is not eligible for check-in.",
      };
      return authResponse({ error: messages[status] ?? "Manual check-in was not recorded." }, status === "invalid" ? 404 : 409);
    }
    if (parsed.data.kind === "resend_event_pass") {
      if (parsed.data.decision !== "resend") return authResponse({ error: "Invalid pass action." }, 422);
      const admin = createAdminClient();
      // The list shows bookings as well as single passes. A booking stands for all of its passes.
      const { data: passes } = await admin
        .from("event_registrations")
        .select("id, event:events(ends_at)")
        .or(`id.eq.${parsed.data.target},paid_registration_id.eq.${parsed.data.target}`)
        .eq("status", "confirmed");
      if (!passes?.length) return authResponse({ error: "There is no confirmed pass to send for this registration." }, 409);
      if (passes.every((pass) => pass.event && Date.parse(pass.event.ends_at) <= Date.now())) return authResponse({ error: "This event is over, so its passes are not sent again." }, 409);
      const sent = await Promise.all(passes.map((pass) => admin.rpc("csc_resend_event_pass", { p_registration_id: pass.id })));
      if (sent.some(({ error, data }) => error || !data)) return authResponse({ error: "Not every pass could be sent again. Please try once more." }, 409);
      scheduleNotificationDelivery();
      return authResponse({ ok: true, message: passes.length === 1 ? "The pass is being sent again." : `${passes.length} passes are being sent again.` });
    }
    if (parsed.data.kind === "delete_registration") {
      const admin = createAdminClient();
      const targetId = parsed.data.target;

      // 1. Check if target exists in paid_event_registrations
      const { data: paidReg } = await admin
        .from("paid_event_registrations")
        .select("id, event_id, full_name, email, reference")
        .eq("id", targetId)
        .maybeSingle();

      if (paidReg) {
        // Cascade delete child passes in event_registrations
        const { data: linkedPasses } = await admin
          .from("event_registrations")
          .select("id")
          .eq("paid_registration_id", targetId);

        if (linkedPasses && linkedPasses.length > 0) {
          const passIds = linkedPasses.map((p) => p.id);
          await admin.from("attendance_checkins").delete().in("registration_id", passIds);
          await admin.from("notifications").delete().in("related_record_id", passIds);
          await admin.from("event_registrations").delete().in("id", passIds);
        }

        // Unlink any order references
        await admin
          .from("event_payment_orders")
          .update({ paid_registration_id: null })
          .eq("paid_registration_id", targetId);

        const { error: delPaidError } = await admin
          .from("paid_event_registrations")
          .delete()
          .eq("id", targetId);

        if (delPaidError) {
          console.error("[admin-actions] registration not deleted:", delPaidError.message);
          return authResponse({ error: "The registration could not be deleted. Please try again." }, 500);
        }

        await recordActivity({ ...ctx, userId: ctx.userId! }, "event.registration.deleted", { type: "paid_event_registrations", id: targetId }, { name: paidReg.full_name, reference: paidReg.reference, event_id: paidReg.event_id });

        revalidateTag("registrations", "max");
        return authResponse({ ok: true, message: "Registration deleted successfully." });
      }

      // 2. Check if target exists in event_registrations (free RSVP or imported registration)
      const { data: eventReg } = await admin
        .from("event_registrations")
        .select("id, event_id, attendee_name, source_email, reference, paid_registration_id")
        .eq("id", targetId)
        .maybeSingle();

      if (eventReg) {
        await admin.from("event_registration_import_metadata").delete().eq("registration_id", targetId);
        await admin.from("attendance_checkins").delete().eq("registration_id", targetId);
        await admin.from("notifications").delete().eq("related_record_id", targetId);

        const { error: delEventRegError } = await admin
          .from("event_registrations")
          .delete()
          .eq("id", targetId);

        if (delEventRegError) {
          console.error("[admin-actions] registration not deleted:", delEventRegError.message);
          return authResponse({ error: "The registration could not be deleted. Please try again." }, 500);
        }

        if (eventReg.paid_registration_id) {
          const { count } = await admin
            .from("event_registrations")
            .select("id", { count: "exact", head: true })
            .eq("paid_registration_id", eventReg.paid_registration_id);
          if ((count ?? 0) === 0) {
            await admin.from("paid_event_registrations").delete().eq("id", eventReg.paid_registration_id);
          }
        }

        await recordActivity({ ...ctx, userId: ctx.userId! }, "event.pass.deleted", { type: "event_registrations", id: targetId }, { name: eventReg.attendee_name, reference: eventReg.reference, event_id: eventReg.event_id });

        revalidateTag("registrations", "max");
        return authResponse({ ok: true, message: "Registration deleted successfully." });
      }

      return authResponse({ error: "Registration record not found or already deleted." }, 404);
    }
    if (parsed.data.kind === "imported_registration") {
      if (parsed.data.decision !== "confirmed") return authResponse({ error: "Imported registrations can only be confirmed after payment review." }, 422);
      const admin = createAdminClient();
      const issued = await issueImportedRegistrationPasses(admin, parsed.data.target);
      if (!issued.ok) return authResponse({ error: issued.error }, 409);
      await admin.from("audit_logs").insert({ action: "event.imported_registration.confirmed", actor_id: ctx.userId, target_type: "event_registrations", target_id: parsed.data.target, after: { status: "confirmed", reference: issued.reference, passCount: issued.passCount } });
      scheduleNotificationDelivery();
      revalidateTag("registrations", "max");
      return authResponse({ ok: true });
    }
    if (parsed.data.kind === "review") {
      if (!["approved", "rejected", "under_review"].includes(parsed.data.decision)) {
        return authResponse({ error: "Invalid review decision." }, 422);
      }
      if (parsed.data.decision === "rejected" && parsed.data.reason.trim().length < 5) {
        return authResponse({ error: "A note of at least 5 characters is required when rejecting a review." }, 422);
      }
      const admin = createAdminClient();
      const { data: review, error: reviewFetchError } = await admin
        .from("reviews")
        .select("id, moderation, user_id, rating, review, kind, event_id, collaboration_id")
        .eq("id", parsed.data.target)
        .maybeSingle();
      if (reviewFetchError || !review) return authResponse({ error: "Review could not be found." }, 404);

      const { error: updateError } = await admin
        .from("reviews")
        .update({ moderation: parsed.data.decision as Database["public"]["Enums"]["review_moderation_status"] })
        .eq("id", parsed.data.target);
      if (updateError) return authResponse({ error: "Review moderation could not be saved." }, 409);

      await admin.from("audit_logs").insert({
        action: `review.${parsed.data.decision}`,
        actor_id: ctx.userId,
        actor_role: ctx.roles[0] || "admin",
        target_type: "review",
        target_id: parsed.data.target,
        before: { moderation: review.moderation },
        after: { moderation: parsed.data.decision, reason: parsed.data.reason },
        correlation_id: randomUUID(),
      });

      if (review.user_id) {
        const title = parsed.data.decision === "approved" ? "Review approved" : "Review update";
        const message = parsed.data.decision === "approved"
          ? "Your CSC community review has been approved."
          : "There is an update to your CSC community review.";
        await admin.from("notifications").insert({
          type: `review.${parsed.data.decision}`,
          channel: "in_app",
          recipient: review.user_id,
          recipient_user_id: review.user_id,
          audience: "member",
          related_record_type: "review",
          related_record_id: parsed.data.target,
          title,
          message,
          action_url: "/profile/reviews",
          payload: { target: parsed.data.target, kind: review.kind || "review" },
          dedupe_key: `review.${parsed.data.decision}:${parsed.data.target}:${parsed.data.decision}`,
          status: "available",
          delivered_at: new Date().toISOString(),
        }).select().maybeSingle();
      }

      for (const tag of ["reviews", "testimonials"]) revalidateTag(tag, { expire: 0 });
      scheduleNotificationDelivery();
      return authResponse({ ok: true });
    }
    const sb = await createClient();
    const { data, error } = await sb.rpc("csc_admin_action", parsed.data);
    if (error) {
      const knownErrors: Record<string, string> = {
        "unverified account": "This account's email must be verified before membership can be approved.",
        "membership unavailable": "The member record is missing or cannot be activated. Ask the member to refresh their account, then retry.",
        "claim already decided": "This claim has already been decided. Refresh the page to see its current status.",
        "not found": "This record could not be found. Refresh the page and try again.",
        "event full": "Cannot confirm registration: the event capacity has been reached.",
        "payment not verified": "Cannot confirm registration: event admission payment has not been verified.",
        "event unavailable": "This event has ended or is not published.",
        "membership ineligible": "The member does not have an active membership.",
        "reason required": "A reason of at least 5 characters is required for this action.",
        "invalid transition": "This record cannot undergo this status transition in its current state. Refresh the page to check its latest status.",
        "forbidden": "You do not have permission to perform this action.",
        "review authors cannot approve their own review": "Review authors cannot approve their own review.",
      };
      const message = parsed.data.kind === "claim"
        ? (knownErrors[error.message] ?? "Membership approval was not saved. Refresh the claim and verify the member account before retrying.")
        : (knownErrors[error.message] ?? error.message ?? "Action was not saved. Check the current record status and try again.");
      return authResponse({ error: message }, 409);
    }
    for (const tag of ["events", "directory", "reviews"]) revalidateTag(tag, { expire: 0 });
    scheduleNotificationDelivery();
    return authResponse({ ok: true, result: data });
  } catch { return authResponse({ error: "Could not process the action." }, 503); }
}
