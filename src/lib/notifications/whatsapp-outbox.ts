import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { sendWhatsAppTemplate, sendWhatsAppTextMessage } from "@/lib/services/whatsapp-gateway";
import { WHATSAPP_SENDING_ENABLED } from "@/lib/whatsapp/sending";

export const SYSTEM_NOTIFICATION_CONTACT_ID = "00000000-0000-0000-0000-000000000000";

// Single source of truth lives in community-pulse.ts (no server-only import there).
export { CSC_WHATSAPP_FOOTER } from "@/lib/services/community-pulse";

/** Templates that need Meta approval before use. See isUsableTemplate() below. */
export const SUBMITTED_TEMPLATES = new Set([
  "csc_agreement_invite",
  "csc_event_ticket_confirmed",
  "csc_event_reminder",
  "csc_event_pass_qr",
  "csc_login_otp",
]);

export interface WhatsAppNotificationPayload {
  recipientPhone: string;
  recipientChatId?: string;
  text: string;
  messageType?: string;
  name?: string;
  idempotencyKey?: string;
  templateName?: string;
  templateVariables?: string[];
  /** Public https image shown in the template's image header (for example the pass QR). */
  templateHeaderImageUrl?: string;
  /** Text for the template's first button (the one-time code for authentication templates). */
  templateButtonParameter?: string;
}

/**
 * Normalizes CommonMark / LLM Markdown into standard WhatsApp formatting.
 * - Converts markdown double or multiple asterisks (**bold** / ****bold****) to single asterisks (*bold*).
 * - Converts ***bold-italic*** to _*bold-italic*_.
 * - Converts markdown headings (# Heading) to *Heading*.
 * - Converts bullet points (* or +) to • to avoid unclosed asterisk formatting bleed.
 * - Cleans stray double-stars and internal whitespace to guarantee native WhatsApp bolding.
 */
export function formatForWhatsApp(text: string): string {
  if (!text) return "";
  let out = text;
  // Convert markdown bullet points (* or + at start of line) to •
  out = out.replace(/^([ \t]*)[\*\+]\s+/gm, "$1• ");
  // Four or more asterisks ****text**** -> *text*
  out = out.replace(/\*{4,}([^\*\r\n]+?)\*{4,}/g, "*$1*");
  // Triple asterisks (bold italic) ***text*** -> _*text*_
  out = out.replace(/\*{3}([^\*\r\n]+?)\*{3}/g, "_*$1*_");
  // Double asterisks (markdown bold) **text** -> *text*
  out = out.replace(/\*{2}([^\*\r\n]+?)\*{2}/g, "*$1*");
  // Markdown headings (# Heading) -> *Heading*
  out = out.replace(/^#{1,6}\s+(.*)$/gm, "*$1*");
  // Clean up any remaining multiple asterisks (** or *** -> *)
  out = out.replace(/\*{2,}/g, "*");
  // Clean spaces right inside bold asterisks e.g. * Vikash * -> *Vikash*, * Vikash* -> *Vikash*, *Vikash * -> *Vikash*
  // Match ONLY horizontal whitespace [ \t], never newlines (\r or \n) to prevent collapsing lines
  out = out.replace(/\*[ \t]+([^\*\r\n]+?)\*/g, "*$1*");
  out = out.replace(/\*([^\*\r\n]+?)[ \t]+\*/g, "*$1*");
  return out;
}

/**
 * Normalizes phone numbers to standard international format (digits only).
 * Converts 10-digit Indian numbers to 91XXXXXXXXXX.
 */
export function normalizePhoneForWhatsApp(input: string): { e164: string; chatId: string } {
  let cleaned = (input || "").replace(/\D/g, "");
  // If user entered 10 digits without country code, assume India +91
  if (cleaned.length === 10) {
    cleaned = "91" + cleaned;
  }
  const chatId = `${cleaned}@c.us`;
  return { e164: cleaned, chatId };
}

/**
 * Enqueues an outgoing notification directly to the Supabase transactional outbox.
 * The background worker claims and dispatches it via WhatsApp Cloud Gateway within seconds.
 */
export async function enqueueWhatsAppNotification(
  payload: WhatsAppNotificationPayload
): Promise<{ success: boolean; outboxId?: string; error?: string; delivered?: boolean }> {
  try {
    const { e164, chatId } = normalizePhoneForWhatsApp(payload.recipientPhone);
    if (!e164 || e164.length < 10) {
      return { success: false, error: "Invalid recipient phone number" };
    }

    const admin = createAdminClient();
    const finalChatId = payload.recipientChatId || chatId;
    const finalKey =
      payload.idempotencyKey ||
      `notif-${payload.messageType || "msg"}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

    const formattedText = formatForWhatsApp(payload.text);

    const { data, error } = await admin
      .from("whatsapp_message_outbox")
      .insert({
        contact_id: SYSTEM_NOTIFICATION_CONTACT_ID,
        recipient_phone: e164,
        recipient_chat_id: finalChatId,
        message_type: payload.messageType || "system_notification",
        message_payload: {
          text: formattedText,
          name: payload.name,
          enqueuedAt: new Date().toISOString(),
        },
        // Without a provider the message is closed at once, so old messages are not sent when one is connected later.
        status: WHATSAPP_SENDING_ENABLED ? "pending" : "cancelled",
        idempotency_key: finalKey,
      })
      .select("id")
      .single();

    if (error) {
      console.error("[enqueueWhatsAppNotification] Database error:", error);
      return { success: false, error: error.message };
    }

    if (!WHATSAPP_SENDING_ENABLED) return { success: true, outboxId: data.id, delivered: false };

    // Direct dispatch through the WhatsApp gateway for instant delivery
    let delivered = false;
    try {
      let sendRes;

      // Note: Meta rejects OTP/passkey templates under UTILITY with INCORRECT_CATEGORY,
      // and phone_verification_success is pending review.
      // Sending unapproved/pending templates can report success while Meta drops them.
      // Therefore, unapproved/pending templates MUST be bypassed in favor of direct text messaging.
      const UNAPPROVED_TEMPLATES = new Set([
        "csc_otp_verification",
        "csc_login_passkey",
        "phone_verification_success",
      ]);

      const candidateTemplate =
        payload.templateName ||
        (payload.messageType === "phone_verification_success"
          ? "phone_verification_success"
          : undefined);

      // Templates submitted to Meta for review. Meta can silently drop a template that is
      // still pending, so these are used ONLY once their name is listed in the
      // WHATSAPP_APPROVED_TEMPLATES env var (comma separated). Until then we send plain text,
      // which is delivered inside WhatsApp's 24 hour customer-service window.
      const approvedEnv = new Set(
        (process.env.WHATSAPP_APPROVED_TEMPLATES || "")
          .split(",")
          .map((n) => n.trim())
          .filter(Boolean),
      );
      const isUsableTemplate = (name: string) =>
        !UNAPPROVED_TEMPLATES.has(name) && (!SUBMITTED_TEMPLATES.has(name) || approvedEnv.has(name));

      const targetTemplate =
        candidateTemplate && isUsableTemplate(candidateTemplate)
          ? candidateTemplate
          : undefined;

      if (targetTemplate) {
        const bodyParams =
          payload.templateVariables && payload.templateVariables.length > 0
            ? payload.templateVariables
            : targetTemplate === "phone_verification_success"
            ? [
                payload.name || "Member",
                e164,
                "https://csc.logicintelligencetechnologies.in/profile",
              ]
            : [];

        sendRes = await sendWhatsAppTemplate({
          recipientPhone: e164,
          templateName: targetTemplate,
          bodyParameters: bodyParams,
          ...(payload.templateHeaderImageUrl
            ? { headerParameter: { type: "image" as const, image: { link: payload.templateHeaderImageUrl } } }
            : {}),
          ...(payload.templateButtonParameter ? { buttonParameter: payload.templateButtonParameter } : {}),
        });

        // If template dispatch fails (e.g. pending approval), seamlessly fall back to text message
        if (!sendRes.success) {
          sendRes = await sendWhatsAppTextMessage({
            recipientPhone: e164,
            text: formattedText,
          });
        }
      } else {
        sendRes = await sendWhatsAppTextMessage({
          recipientPhone: e164,
          text: formattedText,
        });
      }

      delivered = Boolean(sendRes.success);
      if (sendRes.success) {
        await admin
          .from("whatsapp_message_outbox")
          .update({
            status: "delivered",
            sent_at: new Date().toISOString(),
            openwa_message_id: targetTemplate ? `template:${targetTemplate}` : "text_sent",
          })
          .eq("id", data.id);
      } else {
        await admin
          .from("whatsapp_message_outbox")
          .update({
            last_error_message: sendRes.message || "Gateway dispatch failed",
            last_error_code: String(sendRes.code || "DISPATCH_FAILED"),
          })
          .eq("id", data.id);
      }
    } catch (dispatchErr) {
      console.warn("[enqueueWhatsAppNotification] Direct dispatch non-fatal error:", dispatchErr);
    }

    return { success: true, outboxId: data.id, delivered };
  } catch (err) {
    console.error("[enqueueWhatsAppNotification] Exception:", err);
    return {
      success: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}
