import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import { getAdminContext, can } from "@/lib/admin/gate";
import { createInvitation, expireInvitations } from "@/lib/admin/invitations";
import { reservedAccess } from "@/lib/admin/reserved-access";
import { createAdminClient } from "@/lib/supabase/admin";
import { authResponse, readAuthBody } from "@/lib/auth/http";
import { rateLimit, clientIp } from "@/lib/rate-limit";
import { ASSIGNABLE_ROLES, roleDescriptions, roleLabels, rolePermissions, permissionLabels, type AdminRole } from "@/lib/admin/permissions";

export const instant = false;
// Full access belongs to one account, so nobody can be invited as Super Admin.
const roleSchema = z.enum(ASSIGNABLE_ROLES);
const schema = z.object({
  email: z.string().trim().email().max(254),
  role: roleSchema,
  fullName: z.string().trim().max(80).optional().default(""),
  message: z.string().trim().max(500).optional().default(""),
});
const dbClient = () => createAdminClient() as unknown as SupabaseClient;

export async function GET() {
  const context = await getAdminContext();
  if (context.mode !== "live" || !can(context, "roles.manage")) return authResponse({ error: "You do not have access to the administrator invitations." }, 403);
  if (!rateLimit(`admin-invitations:list:${context.userId}`, 30, 60_000).allowed) return authResponse({ error: "Too many requests." }, 429);

  const db = dbClient();
  await expireInvitations();
  const { data: invitations, error } = await db.from("admin_role_invitations")
    .select("id,invitee_email,invitee_name,role,invited_by,status,delivery_status,delivery_attempts,last_delivery_error,expires_at,sent_at,send_at,accepted_at,accepted_by,revoked_at,created_at,updated_at,invitation_message")
    .order("created_at", { ascending: false }).limit(200);
  if (error) return authResponse({ error: "Administrator invitations could not be loaded." }, 503);

  const inviterIds = [...new Set((invitations ?? []).map((row) => row.invited_by as string))];
  const inviterNames = new Map<string, string>();
  const acceptedNames = new Map<string, string>();
  const acceptedIds = [...new Set((invitations ?? []).map((row) => row.accepted_by as string | null).filter((id): id is string => !!id))];
  const admin = createAdminClient();
  const [inviterUsers, acceptedUsers] = await Promise.all([
    Promise.all(inviterIds.slice(0, 100).map(async (id) => [id, await admin.auth.admin.getUserById(id)] as const)),
    Promise.all(acceptedIds.slice(0, 100).map(async (id) => [id, await admin.auth.admin.getUserById(id)] as const)),
  ]);
  for (const [id, result] of inviterUsers) {
    const user = result.data.user;
    inviterNames.set(id, typeof user?.user_metadata?.full_name === "string" ? user.user_metadata.full_name : user?.email ?? "CSC administrator");
  }
  for (const [id, result] of acceptedUsers) {
    const user = result.data.user;
    acceptedNames.set(id, typeof user?.user_metadata?.full_name === "string" ? user.user_metadata.full_name : user?.email ?? "Verified administrator");
  }

  return authResponse({
    roles: roleSchema.options.map((role) => ({
      id: role,
      label: roleLabels[role],
      description: roleDescriptions[role],
      permissions: rolePermissions[role].map((permission) => ({ id: permission, label: permissionLabels[permission] })),
    })),
    invitations: (invitations ?? []).map((row) => ({
      id: row.id,
      email: row.invitee_email,
      fullName: row.invitee_name,
      role: row.role,
      roleLabel: roleLabels[row.role as AdminRole],
      invitedBy: inviterNames.get(row.invited_by as string) ?? "CSC administrator",
      status: row.status,
      deliveryStatus: row.delivery_status,
      attempts: row.delivery_attempts,
      deliveryIssue: row.last_delivery_error,
      expiresAt: row.expires_at,
      sentAt: row.sent_at,
      sendAt: row.send_at,
      acceptedAt: row.accepted_at,
      acceptedBy: row.accepted_by ? acceptedNames.get(row.accepted_by as string) ?? "Verified administrator" : null,
      revokedAt: row.revoked_at,
      createdAt: row.created_at,
      message: row.invitation_message,
    })),
  });
}

export async function POST(request: Request) {
  const { admin: owner, refusal } = await reservedAccess("roles.manage");
  if (refusal) return refusal;
  if (!rateLimit(`admin-invitations:create:${owner.userId}:${clientIp(request)}`, 30, 60 * 60_000).allowed) return authResponse({ error: "Invitation limit reached. Try again later." }, 429);
  const body = await readAuthBody(request);
  const parsed = schema.safeParse(body);
  if (!parsed.success) return authResponse({ error: "Enter a valid email address and administrator role." }, 422);
  await expireInvitations();
  const result = await createInvitation(owner, { ...parsed.data, sendAt: null });
  return result.ok
    ? authResponse({ ok: true, invitationId: result.id, deliveryStatus: "smtp_accepted", invitationUrl: result.invitationUrl }, 201)
    : authResponse({ ok: false, error: result.error, ...(result.id ? { invitationId: result.id } : {}) }, result.status);
}
