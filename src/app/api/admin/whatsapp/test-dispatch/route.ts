import { getAdminContext } from "@/lib/admin/gate";
import { authResponse, isSafeOrigin } from "@/lib/auth/http";
import { enqueueWhatsAppNotification } from "@/lib/notifications/whatsapp-outbox";
import { WHATSAPP_SENDING_ENABLED } from "@/lib/whatsapp/sending";

/** Sends a test message from the WhatsApp Agent page. */
export async function POST(request: Request) {
  if (!isSafeOrigin(request)) return authResponse({ error: "Permission denied." }, 403);
  try {
    const ctx = await getAdminContext();
    if (ctx.mode !== "live" || !ctx.userId || !ctx.permissions.has("members.read")) {
      return authResponse({ error: "Permission denied." }, 403);
    }
    if (!WHATSAPP_SENDING_ENABLED) {
      return authResponse({ error: "WhatsApp is not connected yet, so no test message was sent." }, 503);
    }

    const body = ((await request.json().catch(() => null)) ?? {}) as { phone?: unknown; text?: unknown };
    const phone = typeof body.phone === "string" ? body.phone.replace(/\D/g, "") : "";
    const text = typeof body.text === "string" ? body.text.trim().slice(0, 1000) : "";
    if (phone.length < 10 || phone.length > 15) return authResponse({ error: "Please enter a valid mobile number." }, 422);
    if (!text) return authResponse({ error: "Please write a message." }, 422);

    const sent = await enqueueWhatsAppNotification({
      recipientPhone: phone,
      text,
      messageType: "admin_live_verification",
      name: ctx.displayName || "Admin",
    });
    if (!sent.success || !sent.delivered) {
      if (sent.error) console.error("[test-dispatch]", sent.error);
      return authResponse({ error: sent.reason ?? "The message was not sent. Please try again in a moment." }, 502);
    }
    return authResponse({ ok: true, message: "WhatsApp accepted the message. The list below shows when it is delivered." });
  } catch (err) {
    console.error("[test-dispatch]", err instanceof Error ? err.message : "unknown error");
    return authResponse({ error: "The message was not sent. Please try again in a moment." }, 500);
  }
}
