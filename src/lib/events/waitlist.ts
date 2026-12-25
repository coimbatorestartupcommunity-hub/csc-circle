import { createHash, randomBytes } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { read } from "@/lib/supabase/read";

/** How long a waitlist payment link stays valid after an admin sends it. */
export const WAITLIST_INVITE_TTL_MS = 3 * 24 * 60 * 60 * 1000;

export type WaitlistEntry = {
  id: string;
  event_id: string;
  full_name: string;
  email: string;
  whatsapp: string;
  organization: string | null;
  status: "waiting" | "invited" | "cancelled";
  invite_expires_at: string | null;
};

export function newWaitlistInviteToken(): { token: string; hash: string } {
  const token = randomBytes(32).toString("base64url");
  return { token, hash: hashWaitlistInviteToken(token) };
}

export function hashWaitlistInviteToken(token: string): string {
  return createHash("sha256").update(token.trim()).digest("hex");
}

/**
 * Looks up a waitlist payment link. Returns the entry only while the link is unexpired and
 * still in the "invited" state, so a cancelled or expired link can never be used to pay. Throws when it cannot be read.
 */
export async function findValidWaitlistInvite(admin: SupabaseClient, token: string | undefined | null): Promise<WaitlistEntry | null> {
  if (!token || token.length < 32 || token.length > 128) return null;
  const data = await read(admin
    .from("event_waitlist")
    .select("id,event_id,full_name,email,whatsapp,organization,status,invite_expires_at")
    .eq("invite_token_hash", hashWaitlistInviteToken(token))
    .maybeSingle());
  const entry = data as WaitlistEntry | null;
  if (!entry || entry.status !== "invited") return null;
  if (!entry.invite_expires_at || Date.parse(entry.invite_expires_at) <= Date.now()) return null;
  return entry;
}
