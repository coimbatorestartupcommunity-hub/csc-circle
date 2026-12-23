import { getAdminContext } from "@/lib/admin/gate";
import { authResponse } from "@/lib/auth/http";
import { WHATSAPP_SENDING_ENABLED } from "@/lib/whatsapp/sending";
import { enqueueWhatsAppNotification } from "@/lib/notifications/whatsapp-outbox";

export async function POST(request: Request) {
  try {
    const ctx = await getAdminContext();
    if (ctx.mode !== "live" || !ctx.userId || !ctx.permissions.has("members.read")) {
      return authResponse({ error: "Permission denied." }, 403);
    }

    if (!WHATSAPP_SENDING_ENABLED) {
      return authResponse({ error: "WhatsApp is not connected yet, so no test message was sent." }, 503);
    }

    const body = await request.json();
    const phone = typeof body.phone === "string" ? body.phone.trim() : "";
    const text = typeof body.text === "string" ? body.text.trim() : "";

    if (!phone || phone.length < 10) {
      return authResponse({ error: "Please provide a valid 10-digit mobile number." }, 400);
    }

    const message = text || "This is a test message from CSC Circle.";

    const res = await enqueueWhatsAppNotification({
      recipientPhone: phone,
      text: message,
      messageType: "admin_live_verification",
      name: ctx.displayName || "Admin",
    });

    if (!res.success || res.delivered === false) {
      return authResponse({ error: res.error || "The message was not sent. The reason is shown in the list below." }, 502);
    }

    return authResponse({
      ok: true,
      outboxId: res.outboxId,
      message: "WhatsApp accepted the message. The list below shows when it is delivered.",
    });
  } catch (err) {
    return authResponse(
      { error: err instanceof Error ? err.message : "Internal server error" },
      500
    );
  }
}
