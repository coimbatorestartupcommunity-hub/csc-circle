import "server-only";
import { createHash, randomInt, randomUUID, timingSafeEqual } from "node:crypto";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Json } from "@/lib/supabase/database.types";

/**
 * Six-digit codes for signing in, confirming an email address and changing a password.
 *
 * Every code is one row in the database, because the request that checks it can run on another server than the one that
 * created it. A code belongs to one purpose (its key), lives for ten minutes and works once.
 */
export type OneTimeCodeKind = "phone_login_otp" | "auth_security_code";

const LIFETIME_MS = 10 * 60_000;
/** The queue table needs a contact for every row; this is the one for messages that belong to nobody's enquiry. */
const SYSTEM_CONTACT_ID = "00000000-0000-0000-0000-000000000000";
type StoredCode = { code?: string; account_id?: string | null };

export async function createOneTimeCode({
  kind,
  key,
  accountId = null,
}: {
  kind: OneTimeCodeKind;
  key: string;
  accountId?: string | null;
}): Promise<string> {
  const code = randomInt(100_000, 1_000_000).toString();
  const payload: StoredCode = { code, account_id: accountId };
  const { error } = await createAdminClient().from("whatsapp_message_outbox").insert({
    contact_id: SYSTEM_CONTACT_ID,
    recipient_phone: "code",
    recipient_chat_id: `code:${key}`,
    message_type: kind,
    message_payload: payload as Json,
    status: "delivered",
    idempotency_key: `code-${randomUUID()}`,
  });
  if (error) throw new Error(`The code could not be saved (${error.code ?? "unknown"}).`);
  return code;
}

/**
 * Checks a code and uses it up. Returns null when it is wrong, expired or already used. The latest five codes are
 * accepted, because an earlier message can arrive after a later one.
 */
export async function redeemOneTimeCode({
  kind,
  key,
  code,
}: {
  kind: OneTimeCodeKind;
  key: string;
  code: string;
}): Promise<{ accountId: string | null } | null> {
  const input = (code || "").trim();
  if (!/^\d{6}$/.test(input)) return null;

  const admin = createAdminClient();
  const { data: rows, error } = await admin
    .from("whatsapp_message_outbox")
    .select("id, message_payload")
    .eq("recipient_chat_id", `code:${key}`)
    .eq("message_type", kind)
    .eq("status", "delivered")
    .gte("created_at", new Date(Date.now() - LIFETIME_MS).toISOString())
    .order("created_at", { ascending: false })
    .limit(5);
  if (error) throw new Error(`Codes could not be read (${error.code ?? "unknown"}).`);

  const match = (rows ?? []).find((row) => {
    const stored = (row.message_payload as StoredCode | null)?.code ?? "";
    return stored.length === input.length && timingSafeEqual(Buffer.from(stored), Buffer.from(input));
  });
  if (!match) return null;
  const accountId = (match.message_payload as StoredCode).account_id ?? null;

  // Only one request can turn the row from open to used, so a code sent twice at the same moment still works once.
  const { data: used, error: useError } = await admin
    .from("whatsapp_message_outbox")
    .update({ status: "cancelled", last_error_message: "Code used", message_payload: {} })
    .eq("id", match.id)
    .eq("status", "delivered")
    .select("id");
  if (useError) throw new Error(`The code could not be closed (${useError.code ?? "unknown"}).`);
  if (!used?.length) return null;

  const others = (rows ?? []).filter((row) => row.id !== match.id).map((row) => row.id);
  if (others.length > 0) {
    const { error: closeError } = await admin
      .from("whatsapp_message_outbox")
      .update({ status: "cancelled", last_error_message: "A newer or older code was used", message_payload: {} })
      .in("id", others);
    if (closeError) console.warn("[one-time-codes] older codes could not be closed:", closeError.code ?? "unknown");
  }
  return { accountId };
}

/** The key for confirming an address: valid for this member and this address only. The address itself is not stored. */
export function emailChangeKey(userId: string, email: string): string {
  return `email:${userId}:${createHash("sha256").update(email.trim().toLowerCase()).digest("hex").slice(0, 32)}`;
}
