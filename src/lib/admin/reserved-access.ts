import "server-only";

import { randomUUID } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { can, getAdminContext, type AdminContext } from "@/lib/admin/gate";
import { RESERVED_MESSAGE, type ReservedPermission } from "@/lib/admin/permissions";
import { authResponse } from "@/lib/auth/http";
import { createAdminClient } from "@/lib/supabase/admin";

export type SignedInAdmin = AdminContext & { userId: string };

/**
 * For everything only the Super Admin may do: either the administrator, or the answer to send back.
 * Other administrators are told who can do it, and the attempt appears in the activity log.
 */
export async function reservedAccess(permission: ReservedPermission): Promise<{ admin: SignedInAdmin; refusal: null } | { admin: null; refusal: Response }> {
  const ctx = await getAdminContext();
  if (ctx.mode !== "live" || !ctx.userId) return { admin: null, refusal: authResponse({ error: "Please sign in as an administrator." }, 403) };
  const admin = ctx as SignedInAdmin;
  if (can(ctx, permission)) return { admin, refusal: null };
  await recordActivity(admin, "access.refused", { type: "permission", id: permission });
  return { admin: null, refusal: authResponse({ error: RESERVED_MESSAGE, reserved: true }, 403) };
}

/** Writes who did what into the activity log. A failure here is reported, but never undoes the work itself. */
export async function recordActivity(admin: SignedInAdmin, action: string, target: { type: string; id: string }, details: Record<string, unknown> = {}): Promise<void> {
  try {
    const db = createAdminClient() as unknown as SupabaseClient;
    const { error } = await db.from("audit_logs").insert({
      action,
      actor_id: admin.userId,
      actor_role: admin.roles[0] ?? null,
      target_type: target.type,
      target_id: target.id,
      after: details,
      correlation_id: randomUUID(),
    });
    if (error) console.error("[activity] entry not saved:", action, error.message);
  } catch (error) {
    console.error("[activity] entry not saved:", action, error instanceof Error ? error.message : "unknown error");
  }
}
