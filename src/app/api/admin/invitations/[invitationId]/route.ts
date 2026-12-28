import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import { recordActivity, reservedAccess } from "@/lib/admin/reserved-access";
import { createAdminClient } from "@/lib/supabase/admin";
import { authResponse, readAuthBody } from "@/lib/auth/http";
import { clientIp, rateLimit } from "@/lib/rate-limit";
import { type AdminRole } from "@/lib/admin/permissions";
import { hashToken, newToken, validUntil } from "@/lib/admin/invitations";
import { buildAdminInvitationEmail } from "@/lib/admin/invitation-email";
import { cancelTimedEmail, sendCommunityEmail } from "@/lib/notifications/email";
import { classifyEmailFailure } from "@/lib/notifications/failures";

export const instant = false;
const schema = z.object({ action: z.enum(["resend", "revoke"]) });
const dbClient = () => createAdminClient() as unknown as SupabaseClient;

export async function POST(request: Request, context: { params: Promise<{ invitationId: string }> }) {
  const { admin, refusal } = await reservedAccess("roles.manage");
  if (refusal) return refusal;
  if (!rateLimit(`admin-invitations:action:${admin.userId}:${clientIp(request)}`, 30, 60 * 60_000).allowed) return authResponse({ error: "Invitation action limit reached. Try again later." }, 429);
  const { invitationId } = await context.params;
  if (!z.string().uuid().safeParse(invitationId).success) return authResponse({ error: "Invitation not found." }, 404);
  const body = await readAuthBody(request);
  const parsed = schema.safeParse(body);
  if (!parsed.success) return authResponse({ error: "Select a valid invitation action." }, 422);
  const db = dbClient();
  const { data: invitation, error } = await db.from("admin_role_invitations").select("id,invitee_email,invitee_name,role,status,delivery_status,delivery_attempts,expires_at,updated_at,invitation_message,send_at,email_id").eq("id", invitationId).maybeSingle();
  if (error || !invitation) return authResponse({ error: "Invitation not found." }, 404);

  // An email that waits for its time carries a link that stops working now, so it must not go out.
  const waiting = invitation.status === "pending" && invitation.email_id && Date.parse(String(invitation.send_at)) > Date.now() ? String(invitation.email_id) : null;

  if (parsed.data.action === "revoke") {
    if (invitation.status !== "pending") return authResponse({ error: "Only pending invitations can be revoked." }, 409);
    const now = new Date().toISOString();
    const { data: revoked, error: revokeError } = await db.from("admin_role_invitations").update({ status: "revoked", revoked_at: now, revoked_by: admin.userId, updated_at: now }).eq("id", invitationId).eq("status", "pending").select("id").maybeSingle();
    if (revokeError || !revoked) return authResponse({ error: "This invitation changed while you were working. Refresh its status before trying again." }, 409);
    await recordActivity(admin, "admin.invitation.revoked", { type: "admin_role_invitation", id: invitationId }, { name: invitation.invitee_name || invitation.invitee_email, role: invitation.role });
    const stopped = !waiting || await cancelTimedEmail(waiting);
    return authResponse({ ok: true, status: "revoked", ...(stopped ? {} : { note: "The invitation is withdrawn. Its email could not be stopped, but the link in it does not work." }) });
  }

  if (invitation.status !== "pending") return authResponse({ error: "Only pending invitations can be resent. Create a new invitation for this account." }, 409);
  const now = new Date();
  if (new Date(invitation.expires_at as string) <= now) {
    const { data: expired } = await db.from("admin_role_invitations").update({ status: "expired", updated_at: now.toISOString() }).eq("id", invitationId).eq("status", "pending").select("id").maybeSingle();
    if (expired) await db.from("audit_logs").insert({ action: "admin.invitation.expired", actor_id: null, actor_role: "system", target_type: "admin_role_invitation", target_id: invitationId, after: { role: invitation.role, status: "expired" }, correlation_id: randomUUID() });
    return authResponse({ error: "This invitation has expired. Create a fresh invitation." }, 409);
  }
  if (invitation.delivery_status === "sending" && now.getTime() - new Date(invitation.updated_at as string).getTime() < 5 * 60_000) {
    return authResponse({ error: "An invitation email is already being processed. Wait a few minutes, refresh status, then retry if needed." }, 409);
  }

  if (waiting && !(await cancelTimedEmail(waiting))) return authResponse({ error: "The email that is planned for later could not be stopped, so nothing was changed. Please try again in a moment." }, 503);
  const token = newToken();
  const expiresAt = validUntil(now);
  const nextAttempts = Number(invitation.delivery_attempts ?? 0) + 1;
  const { data: rotated, error: rotateError } = await db.from("admin_role_invitations").update({ token_hash: hashToken(token), delivery_status: "sending", delivery_attempts: nextAttempts, last_delivery_error: null, expires_at: expiresAt.toISOString(), send_at: null, email_id: null, updated_at: now.toISOString() }).eq("id", invitationId).eq("status", "pending").eq("delivery_status", invitation.delivery_status).eq("updated_at", invitation.updated_at).select("id").maybeSingle();
  if (rotateError || !rotated) return authResponse({ error: "This invitation changed while you were working. Refresh the invitation list before trying again." }, 409);

  let delivery: { accepted: true } | { accepted: false; category: string };
  try {
    const email = buildAdminInvitationEmail({ id: invitationId, token, role: invitation.role as AdminRole, expiresAt, fullName: (invitation.invitee_name as string | null) ?? "", message: (invitation.invitation_message as string | null) ?? "" });
    await sendCommunityEmail({ to: invitation.invitee_email as string, subject: email.subject, text: email.text, html: email.html, notificationId: invitationId, viaResend: true, attempt: nextAttempts });
    delivery = { accepted: true };
  } catch (cause) {
    delivery = { accepted: false, category: classifyEmailFailure(cause).code };
  }
  const { data: delivered, error: deliveryError } = await db.from("admin_role_invitations").update({
    delivery_status: delivery.accepted ? "smtp_accepted" : "failed",
    delivery_attempts: nextAttempts,
    last_delivery_error: delivery.accepted ? null : delivery.category,
    sent_at: delivery.accepted ? new Date().toISOString() : null,
    updated_at: new Date().toISOString(),
  }).eq("id", invitationId).eq("delivery_status", "sending").eq("updated_at", now.toISOString()).select("id,status").maybeSingle();
  await recordActivity(admin, delivery.accepted ? "admin.invitation.resent" : "admin.invitation.delivery_failed", { type: "admin_role_invitation", id: invitationId }, {
    name: invitation.invitee_name || invitation.invitee_email, role: invitation.role, deliveryStatus: delivery.accepted ? "smtp_accepted" : "failed", attempt: nextAttempts,
  });
  if (deliveryError || !delivered) return authResponse({ error: "The email was sent, but the result could not be saved. Refresh the list before trying again." }, 503);
  return delivery.accepted
    ? authResponse({ ok: true, deliveryStatus: "smtp_accepted" })
    : authResponse({ ok: false, error: "The email could not be sent. Please try again in a moment." }, 503);
}
