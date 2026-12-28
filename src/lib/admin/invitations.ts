import "server-only";

import { createHash, randomBytes, randomUUID } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { buildAdminInvitationEmail } from "@/lib/admin/invitation-email";
import { roleLabels, type AdminRole } from "@/lib/admin/permissions";
import { recordActivity, type SignedInAdmin } from "@/lib/admin/reserved-access";
import { sendCommunityEmail } from "@/lib/notifications/email";
import { classifyEmailFailure } from "@/lib/notifications/failures";
import { createAdminClient } from "@/lib/supabase/admin";

const HOURS_VALID = 72;
const db = () => createAdminClient() as unknown as SupabaseClient;
export const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");
export const newToken = () => randomBytes(32).toString("base64url");
/** The link works for 72 hours, counted from the moment the email arrives. */
export const validUntil = (sentAt: Date) => new Date(sentAt.getTime() + HOURS_VALID * 60 * 60 * 1000);

export async function expireInvitations(): Promise<void> {
  const now = new Date().toISOString();
  const { data: expired } = await db().from("admin_role_invitations").update({ status: "expired", updated_at: now })
    .eq("status", "pending").lte("expires_at", now).select("id,role");
  if (expired?.length) await db().from("audit_logs").insert(expired.map((row) => ({
    action: "admin.invitation.expired", actor_id: null, actor_role: "system", target_type: "admin_role_invitation", target_id: row.id,
    after: { role: row.role, status: "expired" }, correlation_id: randomUUID(),
  })));
}

async function findVerifiedAccount(admin: SupabaseClient, email: string) {
  for (let page = 1; page <= 20; page++) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 1000 });
    if (error) return null;
    const match = data.users.find((user) => user.email?.toLowerCase() === email && Boolean(user.email_confirmed_at));
    if (match) return match.id;
    if (data.users.length < 1000) return null;
  }
  return null;
}

export interface NewInvitation {
  email: string;
  role: AdminRole;
  fullName: string;
  message: string;
  /** The email arrives at this time. Null sends it at once. */
  sendAt: Date | null;
}
export type InvitationResult = { ok: true; id: string; invitationUrl: string | null } | { ok: false; status: number; error: string; id?: string; invitationUrl?: string | null };

/** Creates the invitation and hands its email over. Access exists only after the person has accepted it. */
export async function createInvitation(owner: SignedInAdmin, input: NewInvitation): Promise<InvitationResult> {
  const now = new Date();
  const expiresAt = validUntil(input.sendAt ?? now);
  const email = input.email.trim().toLowerCase();
  const token = newToken();
  const id = randomUUID();
  const { data: row, error: insertError } = await db().from("admin_role_invitations").insert({
    id, invitee_email: input.email.trim(), invitee_name: input.fullName || null, normalized_email: email, role: input.role, token_hash: hashToken(token),
    invited_by: owner.userId, status: "pending", delivery_status: "sending", delivery_attempts: 1, expires_at: expiresAt.toISOString(),
    invitation_message: input.message || null, send_at: input.sendAt?.toISOString() ?? null,
  }).select("id").single();
  if (insertError || !row) {
    return insertError?.code === "23505"
      ? { ok: false, status: 409, error: "A pending invitation already exists for this email. Review it below or revoke it first." }
      : { ok: false, status: 503, error: "The invitation could not be created." };
  }

  // Somebody with an account also finds a message inside the website. A timed invitation comes by email only, at its time.
  const inviteeId = input.sendAt ? null : await findVerifiedAccount(db(), email);
  if (inviteeId) {
    const { error: inboxError } = await db().from("notifications").insert({
      type: "admin.invitation.received", channel: "in_app", recipient: email, recipient_user_id: inviteeId, audience: "member",
      related_record_type: "admin_role_invitations", related_record_id: id, title: "Administrator invitation received",
      message: `You have been invited to join the CSC Circle administration team as ${roleLabels[input.role]}. Review the role and accept using this verified account.`,
      action_url: `/admin/accept-invitation?invitationId=${encodeURIComponent(id)}`,
      payload: { role: input.role, expiresAt: expiresAt.toISOString() }, dedupe_key: `admin.invitation:${id}`, status: "available", delivered_at: now.toISOString(),
    });
    if (inboxError) console.error("[invitations] the in-app message was not saved:", inboxError.message);
  }

  let invitationUrl: string | null = null;
  let emailId: string | null = null;
  let problem: string | null = null;
  try {
    const mail = buildAdminInvitationEmail({ id, token, role: input.role, expiresAt, fullName: input.fullName, message: input.message });
    invitationUrl = mail.invitationUrl;
    const sent = await sendCommunityEmail({ to: email, subject: mail.subject, text: mail.text, html: mail.html, notificationId: id, viaResend: true, ...(input.sendAt ? { sendAt: input.sendAt } : {}) });
    emailId = sent.messageId || null;
  } catch (cause) {
    problem = classifyEmailFailure(cause).code;
  }
  const { error: updateError } = await db().from("admin_role_invitations").update({
    ...(problem ? { delivery_status: "failed", last_delivery_error: problem, send_at: null } : { delivery_status: "smtp_accepted", last_delivery_error: null, sent_at: (input.sendAt ?? new Date()).toISOString(), email_id: input.sendAt ? emailId : null }),
    updated_at: new Date().toISOString(),
  }).eq("id", id);
  await recordActivity(owner, problem ? "admin.invitation.delivery_failed" : "admin.invitation.created", { type: "admin_role_invitation", id }, {
    name: input.fullName || email, email, role: input.role, status: "pending", deliveryStatus: problem ? "failed" : "smtp_accepted", ...(input.sendAt ? { sendAt: input.sendAt.toISOString() } : {}),
  });
  if (updateError) return { ok: false, status: 503, id, invitationUrl, error: "The invitation was created, but its status could not be saved. Refresh the list before trying again." };
  if (problem) return { ok: false, status: 503, id, invitationUrl, error: "The invitation is saved, but the email could not be sent. Please press Send Again in the list to try again." };
  return { ok: true, id, invitationUrl };
}
