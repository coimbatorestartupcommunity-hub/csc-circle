import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { getRedisClient, withRedisTimeout } from "@/lib/redis/client";
import { isRedisEnabled } from "@/lib/redis/config";
import { isMsg91WidgetOtpEnabled, sendWidgetOtp, verifyWidgetOtp } from "@/lib/services/msg91-otp-widget";

/**
 * Remembers which MSG91 request belongs to which mobile number, so the code typed on the login page can be checked.
 * Stored in memory, Redis (when enabled) and the database, because serverless instances do not share memory.
 */

const WIDGET_OUTBOX_TYPE = "phone_login_otp_widget";
const TTL_SECONDS = 15 * 60;
const memory = new Map<string, { reqId: string; expiresAt: number }>();

function redisKey(raw10: string) {
  return `auth:phone_otp_widget:${raw10}`;
}

/** Asks MSG91 to send the code on WhatsApp. True means MSG91 accepted it, so no second message should be sent. */
export async function sendOtpViaWidget(e164: string, raw10: string): Promise<boolean> {
  if (!isMsg91WidgetOtpEnabled()) return false;
  const sent = await sendWidgetOtp(e164);
  if (!sent.ok) {
    console.warn("[phone-otp-widget] MSG91 did not accept the code:", sent.error);
    return false;
  }

  memory.set(raw10, { reqId: sent.reqId, expiresAt: Date.now() + TTL_SECONDS * 1000 });

  if (isRedisEnabled()) {
    try {
      const client = getRedisClient();
      if (client) await withRedisTimeout(client.set(redisKey(raw10), sent.reqId, { ex: TTL_SECONDS }));
    } catch (err) {
      console.warn("[phone-otp-widget] Redis store skipped:", err);
    }
  }

  try {
    const admin = createAdminClient();
    await admin.from("whatsapp_message_outbox").insert({
      contact_id: "00000000-0000-0000-0000-000000000000",
      recipient_phone: e164,
      recipient_chat_id: `${e164}@c.us`,
      message_type: WIDGET_OUTBOX_TYPE,
      message_payload: { reqId: sent.reqId, raw10, expires_at: new Date(Date.now() + TTL_SECONDS * 1000).toISOString() },
      status: "delivered",
      idempotency_key: `otpw-${e164}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    });
  } catch (err) {
    console.warn("[phone-otp-widget] database store skipped:", err);
  }
  return true;
}

async function findRequestId(e164: string, raw10: string): Promise<{ reqId: string; outboxId?: string } | null> {
  const mem = memory.get(raw10);
  if (mem && mem.expiresAt > Date.now()) return { reqId: mem.reqId };

  if (isRedisEnabled()) {
    try {
      const client = getRedisClient();
      if (client) {
        const value = await withRedisTimeout(client.get<string>(redisKey(raw10)));
        if (typeof value === "string" && value.trim()) return { reqId: value.trim() };
      }
    } catch {
      // fall through to the database
    }
  }

  try {
    const admin = createAdminClient();
    const since = new Date(Date.now() - TTL_SECONDS * 1000).toISOString();
    const { data } = await admin
      .from("whatsapp_message_outbox")
      .select("id, message_payload")
      .or(`recipient_phone.eq.${e164},recipient_phone.eq.${raw10}`)
      .eq("message_type", WIDGET_OUTBOX_TYPE)
      .gte("created_at", since)
      .neq("status", "cancelled")
      .order("created_at", { ascending: false })
      .limit(1);
    const row = data?.[0];
    const reqId = (row?.message_payload as { reqId?: unknown } | null)?.reqId;
    if (row && typeof reqId === "string" && reqId) return { reqId, outboxId: row.id as string };
  } catch (err) {
    console.warn("[phone-otp-widget] database lookup skipped:", err);
  }
  return null;
}

/** Checks a typed code against the most recent MSG91 request for this number. False when there is none or it is wrong. */
export async function verifyOtpViaWidget(e164: string, raw10: string, code: string): Promise<boolean> {
  if (!isMsg91WidgetOtpEnabled()) return false;
  const pending = await findRequestId(e164, raw10);
  if (!pending) return false;
  const ok = await verifyWidgetOtp(pending.reqId, code);
  if (!ok) return false;

  // Single use: forget the request once it has been verified.
  memory.delete(raw10);
  if (isRedisEnabled()) {
    try {
      const client = getRedisClient();
      if (client) await withRedisTimeout(client.del(redisKey(raw10)));
    } catch {
      // ignore
    }
  }
  if (pending.outboxId) {
    try {
      await createAdminClient()
        .from("whatsapp_message_outbox")
        .update({ status: "cancelled", last_error_message: `Verified at ${new Date().toISOString()}` })
        .eq("id", pending.outboxId);
    } catch {
      // ignore
    }
  }
  return true;
}
