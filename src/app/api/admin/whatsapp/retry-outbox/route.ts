import { getAdminContext } from "@/lib/admin/gate";
import { authResponse, isSafeOrigin } from "@/lib/auth/http";
import { NOT_RESENDABLE, resendWhatsAppMessage } from "@/lib/notifications/whatsapp-outbox";
import { createAdminClient } from "@/lib/supabase/admin";
import { WHATSAPP_SENDING_ENABLED } from "@/lib/whatsapp/sending";
import { isWhatsAppPaused } from "@/lib/whatsapp/pause";

const COLUMNS = "id, recipient_phone, message_type, message_payload, attempts";

/** Sends one failed message again, or all of them (the newest 50 at a time). */
export async function POST(request: Request) {
  if (!isSafeOrigin(request)) return authResponse({ error: "Permission denied." }, 403);
  try {
    const ctx = await getAdminContext();
    if (ctx.mode !== "live" || !ctx.userId || !ctx.permissions.has("members.read")) {
      return authResponse({ error: "Permission denied." }, 403);
    }
    if (!WHATSAPP_SENDING_ENABLED) return authResponse({ error: "WhatsApp is not connected yet, so nothing was sent." }, 503);
    if (await isWhatsAppPaused()) return authResponse({ error: "WhatsApp is paused, so nothing was sent. Release the pause first." }, 503);

    const body = ((await request.json().catch(() => null)) ?? {}) as { messageId?: unknown; retryAllFailed?: unknown };
    const messageId = typeof body.messageId === "string" ? body.messageId.trim() : "";
    const admin = createAdminClient();

    if (messageId) {
      const { data: row, error } = await admin.from("whatsapp_message_outbox").select(COLUMNS).eq("id", messageId).maybeSingle();
      if (error || !row) return authResponse({ error: "This message no longer exists. Refresh the page." }, 404);
      const reason = await resendWhatsAppMessage(row);
      return reason ? authResponse({ error: reason }, 502) : authResponse({ ok: true, message: "The message was sent again." });
    }

    if (body.retryAllFailed === true) {
      const { data, error } = await admin
        .from("whatsapp_message_outbox")
        .select(COLUMNS)
        .eq("status", "failed")
        .not("message_type", "in", `(${NOT_RESENDABLE.join(",")})`)
        .order("created_at", { ascending: false })
        .limit(50);
      if (error) return authResponse({ error: "The failed messages could not be loaded. Please try again." }, 500);
      const rows = data ?? [];
      let sent = 0;
      for (const row of rows) if ((await resendWhatsAppMessage(row)) === null) sent++;
      const failed = rows.length - sent;
      if (!rows.length) return authResponse({ error: "There is no failed message that can be sent again." }, 409);
      if (!sent) return authResponse({ error: "None of the messages could be sent. The reasons are shown in the list." }, 502);
      return authResponse({
        ok: true,
        message: `${sent} ${sent === 1 ? "message was" : "messages were"} sent again${failed ? `, ${failed} could not be sent` : ""}.`,
      });
    }

    return authResponse({ error: "Choose a message to send again." }, 400);
  } catch (err) {
    console.error("[retry-outbox]", err instanceof Error ? err.message : "unknown error");
    return authResponse({ error: "The messages could not be sent. Please try again." }, 500);
  }
}
