import "server-only";

import type { Administrator } from "@/lib/admin/administrators";
import type { AdminRole } from "@/lib/admin/permissions";
import type { LooseClient } from "@/lib/finance/finance-settings";
import { createAdminClient } from "@/lib/supabase/admin";
import { read } from "@/lib/supabase/read";
import { TEAM_ADDRESSES, type TeamAddress } from "@/lib/team/addresses";

export type AccessState =
  | { kind: "ready" | "expired" }
  | { kind: "invited" | "undelivered"; invitationId: string; role: AdminRole; expiresAt: string }
  /** The email waits for its time. */
  | { kind: "timed"; invitationId: string; role: AdminRole; expiresAt: string; sendAt: string }
  | { kind: "member"; roles: AdminRole[] };

export type TeamAccessRow = TeamAddress & { state: AccessState };

interface Invitation { id: string; normalized_email: string; role: AdminRole; status: string; delivery_status: string; expires_at: string; send_at: string | null }

/** For every address of the core team: whether it has access, waits for an answer to its invitation, or can be invited now. */
export async function teamAccess(administrators: Administrator[], now = Date.now()): Promise<TeamAccessRow[]> {
  const invitations = (await read((createAdminClient() as unknown as LooseClient).from("admin_role_invitations")
    .select("id,normalized_email,role,status,delivery_status,expires_at,send_at").in("normalized_email", TEAM_ADDRESSES.map((person) => person.email))
    .order("created_at", { ascending: false }).limit(200))) as Invitation[];
  return TEAM_ADDRESSES.map((person) => {
    const administrator = administrators.find((one) => one.email.toLowerCase() === person.email);
    if (administrator) return { ...person, state: { kind: "member", roles: administrator.roles } };
    const last = invitations.find((one) => one.normalized_email === person.email);
    if (last?.status === "pending" && Date.parse(last.expires_at) > now) {
      if (last.send_at && Date.parse(last.send_at) > now && last.delivery_status !== "failed") return { ...person, state: { kind: "timed", invitationId: last.id, role: last.role, expiresAt: last.expires_at, sendAt: last.send_at } };
      return { ...person, state: { kind: last.delivery_status === "failed" ? "undelivered" : "invited", invitationId: last.id, role: last.role, expiresAt: last.expires_at } };
    }
    return { ...person, state: { kind: last && ["pending", "expired"].includes(last.status) ? "expired" : "ready" } };
  });
}
