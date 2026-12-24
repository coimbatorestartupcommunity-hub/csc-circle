import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { isTemplateApproved, sendWhatsAppTemplate, sendWhatsAppTextMessage, type WhatsAppSendResult } from "@/lib/services/whatsapp-gateway";
import { getSubsystemMaintenanceConfig } from "@/lib/services/system-settings";
import { WHATSAPP_SENDING_ENABLED } from "@/lib/whatsapp/sending";
import { phoneKey } from "@/lib/phone/key";
import { isWhatsAppUserId, whatsAppAddress } from "@/lib/whatsapp/meta-webhook";

export const SYSTEM_NOTIFICATION_CONTACT_ID = "00000000-0000-0000-0000-000000000000";

// Single source of truth lives in community-pulse.ts (no server-only import there).
export { CSC_WHATSAPP_FOOTER } from "@/lib/services/community-pulse";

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
  /** Use the full text while the chat is open, and the template only when WhatsApp no longer accepts free text. */
  preferText?: boolean;
  /** The caller knows that this person wrote to us in the last 24 hours. */
  chatOpen?: boolean;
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
  // Special hyphens and spaces look normal but break links, email addresses and phone numbers.
  let out = text.replace(/[\u2010\u2011]/g, "-").replace(/[\u00A0\u202F]/g, " ").replace(/[ \t]+$/gm, "");
  // Ruler lines and long dashes look like code on a phone: drop the lines, and turn " — " into a comma.
  out = out.replace(/^[ \t]*[─━═—–_=-]{3,}[ \t]*(\r?\n|$)/gm, "").replace(/[ \t]*—[ \t]*/g, ", ");
  // Convert markdown bullet points (* or + at start of line) to •
  out = out.replace(/^([ \t]*)[\*\+-][ \t]+/gm, "$1• ");
  // [text](https://link) -> text: https://link (WhatsApp shows markdown links as raw symbols)
  out = out.replace(/\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)/g, (_, label: string, url: string) => (label.trim() === url ? url : `${label}: ${url}`));
  // Headings that already contain bold: ## **Title** -> ## Title
  out = out.replace(/^(#{1,6}\s+)(.*)$/gm, (_, hashes: string, title: string) => hashes + title.replace(/\*/g, "").trim());
  // ~~struck~~ -> ~struck~
  out = out.replace(/~~([^~\r\n]+)~~/g, "~$1~");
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
  // Clean spaces inside a bold pair: * Vikash * -> *Vikash*. Pairs are matched in order, so the space between
  // two bold words is kept.
  out = out.replace(/\*([^\*\r\n]+)\*/g, (whole, inner: string) => (inner.trim() ? `*${inner.trim()}*` : whole));
  return out;
}

/**
 * Normalizes phone numbers to standard international format (digits only).
 * Converts 10-digit Indian numbers to 91XXXXXXXXXX. The ID of a person who hides the number stays as it is.
 */
export function normalizePhoneForWhatsApp(input: string): { e164: string; chatId: string } {
  const address = whatsAppAddress(input);
  const e164 = isWhatsAppUserId(address) ? address : phoneKey(input);
  return { e164, chatId: `${e164}@c.us` };
}

/**
 * WhatsApp delivers ordinary text only to people who wrote to us in the last 24 hours. Everyone else needs an approved
 * template. Meta accepts the text anyway and rejects it later, so we check first and record the real reason.
 */
async function hasOpenChat(phone: string): Promise<boolean> {
  try {
    const { data, error } = await createAdminClient()
      .from("whatsapp_message_outbox")
      .select("id")
      .eq("recipient_phone", phone)
      .eq("message_type", "inbound_user_message")
      .gte("created_at", new Date(Date.now() - 24 * 3_600_000).toISOString())
      .limit(1);
    return error || !Array.isArray(data) ? true : data.length > 0;
  } catch {
    // Unknown: let Meta decide.
    return true;
  }
}

/** Messages a person has just asked for. They are sent even while the switch "Messages from CSC" is off. */
const ALWAYS_SENT = ["phone_login_otp", "support_reply", "admin_live_verification"];

/** Sends one message the best way WhatsApp allows: an approved template, or plain text while the chat is open. */
async function dispatch(payload: WhatsAppNotificationPayload, phone: string, text: string): Promise<WhatsAppSendResult> {
  if (!ALWAYS_SENT.includes(payload.messageType ?? "") && (await getSubsystemMaintenanceConfig()).whatsappOutbound?.paused) {
    return { success: false, code: "PAUSED", message: "Not sent: WhatsApp messages from CSC are paused in Maintenance Controls." };
  }
  const chatIsOpen = async () => payload.chatOpen === true || (await hasOpenChat(phone));
  const sendText = () => sendWhatsAppTextMessage({ recipientPhone: phone, text });
  const wanted = payload.templateName || (payload.messageType === "phone_verification_success" ? "phone_verification_success" : undefined);

  // Meta can silently drop a template that is still in review, so only approved ones are used. Plain text is the
  // fallback, and it reaches people who wrote to us in the last 24 hours.
  const useText = payload.preferText === true && (await chatIsOpen());
  const template = wanted && !useText && (await isTemplateApproved(wanted)) ? wanted : undefined;
  if (template) {
    const sent = await sendWhatsAppTemplate({
      recipientPhone: phone,
      templateName: template,
      bodyParameters: payload.templateVariables?.length
        ? payload.templateVariables
        : template === "phone_verification_success"
          ? [payload.name || "Member", phone, "https://csc.logicintelligencetechnologies.in/profile"]
          : [],
      ...(payload.templateHeaderImageUrl
        ? { headerParameter: { type: "image" as const, image: { link: payload.templateHeaderImageUrl } } }
        : {}),
      ...(payload.templateButtonParameter ? { buttonParameter: payload.templateButtonParameter } : {}),
    });
    // If the template is refused, plain text still reaches people with an open chat.
    return !sent.success && sent.code !== "PAUSED" && (await chatIsOpen()) ? sendText() : sent;
  }
  if (useText || (await chatIsOpen())) return sendText();
  return {
    success: false,
    code: "NO_OPEN_CHAT",
    message: "Not sent: this person has not messaged us in the last 24 hours and no approved template covers this message.",
  };
}

/** The columns that record what happened when a message was sent. */
function outcome(sent: WhatsAppSendResult) {
  const now = new Date().toISOString();
  return sent.success
    ? // Meta's delivery update turns this into delivered or failed.
      { status: "accepted_by_gateway", sent_at: now, updated_at: now, openwa_message_id: sent.messageId ?? null, last_error_message: null, last_error_code: null }
    : {
        // A paused or not allowed message is closed, so an old message is never sent by surprise later.
        status: sent.code === "PAUSED" || sent.code === "NO_OPEN_CHAT" ? "cancelled" : "failed",
        updated_at: now,
        last_error_message: sent.message || "Gateway dispatch failed",
        last_error_code: String(sent.code || "DISPATCH_FAILED"),
      };
}

/**
 * Enqueues an outgoing notification directly to the Supabase transactional outbox.
 * It is sent straight away through Meta's Cloud API, and the row keeps the real outcome.
 */
export async function enqueueWhatsAppNotification(
  payload: WhatsAppNotificationPayload
): Promise<{ success: boolean; outboxId?: string; error?: string; delivered?: boolean; reason?: string; code?: string }> {
  try {
    const { e164, chatId } = normalizePhoneForWhatsApp(payload.recipientPhone);
    if (!e164 || e164.length < 10) {
      return { success: false, error: "Invalid recipient phone number" };
    }

    const admin = createAdminClient();
    const finalKey =
      payload.idempotencyKey ||
      `notif-${payload.messageType || "msg"}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const text = formatForWhatsApp(payload.text);

    const { data, error } = await admin
      .from("whatsapp_message_outbox")
      .insert({
        contact_id: SYSTEM_NOTIFICATION_CONTACT_ID,
        recipient_phone: e164,
        recipient_chat_id: payload.recipientChatId || chatId,
        message_type: payload.messageType || "system_notification",
        message_payload: {
          text,
          name: payload.name,
          enqueuedAt: new Date().toISOString(),
          // Kept so that "Send again" uses the same template. One-time codes (templates with a code button) are left out.
          ...(payload.templateName && !payload.templateButtonParameter
            ? { template: { name: payload.templateName, variables: payload.templateVariables ?? [], image: payload.templateHeaderImageUrl ?? null } }
            : {}),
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
    let sent: WhatsAppSendResult | null = null;
    try {
      sent = await dispatch(payload, e164, text);
      await admin.from("whatsapp_message_outbox").update(outcome(sent)).eq("id", data.id);
    } catch (dispatchErr) {
      console.warn("[enqueueWhatsAppNotification] Direct dispatch non-fatal error:", dispatchErr);
    }

    return {
      success: true,
      outboxId: data.id,
      delivered: Boolean(sent?.success),
      ...(sent && !sent.success ? { reason: sent.message, code: String(sent.code ?? "") } : {}),
    };
  } catch (err) {
    console.error("[enqueueWhatsAppNotification] Exception:", err);
    return {
      success: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

/** One-time codes have expired by the time someone retries, and received messages were never ours to send. */
export const NOT_RESENDABLE = ["phone_login_otp", "phone_login_otp_widget", "auth_security_code", "inbound_user_message"];

/** Sends a stored message again, the same way as the first time, and saves what really happened. Returns why it was not sent, or null. */
export async function resendWhatsAppMessage(row: {
  id: string;
  recipient_phone: string;
  message_type: string | null;
  message_payload: unknown;
  attempts: number | null;
}): Promise<string | null> {
  const stored = (row.message_payload ?? {}) as { text?: unknown; name?: unknown; template?: { name?: unknown; variables?: unknown; image?: unknown } };
  if ((row.message_type && NOT_RESENDABLE.includes(row.message_type)) || typeof stored.text !== "string" || !stored.text.trim()) {
    return "This type of message cannot be sent again.";
  }
  const template = stored.template;
  const sent = await dispatch(
    {
      recipientPhone: row.recipient_phone,
      text: stored.text,
      messageType: row.message_type ?? undefined,
      name: typeof stored.name === "string" ? stored.name : undefined,
      templateName: typeof template?.name === "string" ? template.name : undefined,
      templateVariables: Array.isArray(template?.variables) ? template.variables.map(String) : undefined,
      templateHeaderImageUrl: typeof template?.image === "string" ? template.image : undefined,
    },
    row.recipient_phone,
    stored.text,
  );
  const { error } = await createAdminClient()
    .from("whatsapp_message_outbox")
    .update({ ...outcome(sent), attempts: (row.attempts ?? 0) + 1 })
    .eq("id", row.id);
  if (error) console.error(`[resendWhatsAppMessage] could not save the result: ${error.code}`);
  return sent.success ? null : (sent.message ?? "WhatsApp did not accept the message.");
}
