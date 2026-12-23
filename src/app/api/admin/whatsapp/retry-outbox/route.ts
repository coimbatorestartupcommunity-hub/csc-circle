import { getAdminContext } from "@/lib/admin/gate";
import { authResponse } from "@/lib/auth/http";
import { createAdminClient } from "@/lib/supabase/admin";
import { sendWhatsAppTextMessage } from "@/lib/services/whatsapp-gateway";
import { WHATSAPP_SENDING_ENABLED } from "@/lib/whatsapp/sending";
import { isWhatsAppPaused } from "@/lib/whatsapp/pause";

type OutboxRow = { id: string; recipient_phone: string; message_type: string; message_payload: unknown; attempts: number | null };

const COLUMNS = "id, recipient_phone, message_type, message_payload, attempts";
/** One-time codes have expired by the time someone retries, and received messages were never ours to send. */
const NOT_RESENDABLE = ["phone_login_otp", "auth_security_code", "inbound_user_message"];

/** Sends the message again and saves what really happened. Returns the reason when it was not sent. */
async function resend(row: OutboxRow): Promise<string | null> {
  const text = (row.message_payload as { text?: unknown } | null)?.text;
  if (NOT_RESENDABLE.includes(row.message_type) || typeof text !== "string" || !text.trim()) {
    return "This type of message cannot be sent again.";
  }
  const result = await sendWhatsAppTextMessage({ recipientPhone: row.recipient_phone, text });
  const now = new Date().toISOString();
  const { error } = await createAdminClient()
    .from("whatsapp_message_outbox")
    .update({
      attempts: (row.attempts ?? 0) + 1,
      updated_at: now,
      ...(result.success
        ? { status: "accepted_by_gateway", sent_at: now, openwa_message_id: result.messageId ?? null, last_error_message: null, last_error_code: null }
        : { status: "failed", last_error_message: result.message ?? "Not sent", last_error_code: String(result.code ?? "") }),
    })
    .eq("id", row.id);
  if (error) console.error(`[retry-outbox] could not save the result: ${error.code}`);
  return result.success ? null : (result.message ?? "Not sent");
}

export async function POST(request: Request) {
  try {
    const ctx = await getAdminContext();
    if (ctx.mode !== "live" || !ctx.userId || !ctx.permissions.has("members.read")) {
      return authResponse({ error: "Permission denied." }, 403);
    }
    if (!WHATSAPP_SENDING_ENABLED) return authResponse({ error: "WhatsApp is not connected yet, so nothing was sent." }, 503);
    if (await isWhatsAppPaused()) return authResponse({ error: "WhatsApp is paused, so nothing was sent. Release the lock first." }, 503);

    const body = await request.json().catch(() => ({}));
    const messageId = typeof body.messageId === "string" ? body.messageId.trim() : "";
    const sb = createAdminClient();

    if (messageId) {
      const { data: row, error } = await sb.from("whatsapp_message_outbox").select(COLUMNS).eq("id", messageId).maybeSingle();
      if (error || !row) return authResponse({ error: "Message not found." }, 404);
      const reason = await resend(row as OutboxRow);
      return reason ? authResponse({ error: `Not sent: ${reason}` }, 502) : authResponse({ ok: true, message: "Message sent again." });
    }

    if (body.retryAllFailed) {
      const { data, error } = await sb
        .from("whatsapp_message_outbox")
        .select(COLUMNS)
        .eq("status", "failed")
        .not("message_type", "in", `(${NOT_RESENDABLE.join(",")})`)
        .order("created_at", { ascending: false })
        .limit(50);
      if (error) return authResponse({ error: "The failed messages could not be loaded." }, 500);
      let sent = 0;
      for (const row of (data ?? []) as OutboxRow[]) if (!(await resend(row))) sent++;
      const failed = (data?.length ?? 0) - sent;
      return authResponse({ ok: true, retriedCount: sent, message: `${sent} message(s) sent again${failed ? `, ${failed} still could not be sent` : ""}.` });
    }

    return authResponse({ error: "Provide messageId or retryAllFailed." }, 400);
  } catch (err) {
    console.error("[retry-outbox]", err instanceof Error ? err.message : "unknown error");
    return authResponse({ error: "The messages could not be sent. Please try again." }, 500);
  }
}
