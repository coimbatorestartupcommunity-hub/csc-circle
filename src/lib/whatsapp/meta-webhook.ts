import { createHmac, timingSafeEqual } from "node:crypto";

/** Pure helpers for Meta's WhatsApp webhook: signature check, setup handshake and payload parsing. */

/**
 * People with a WhatsApp username can hide their phone number. Meta then sends an ID such as "IN.13491208655302741918".
 * It works for replying, but it is not a phone number and must never be compared with one.
 */
export function isWhatsAppUserId(value: string): boolean {
  return /^[A-Z]{2}\.[A-Za-z0-9.]+$/.test(value);
}

/** The address to reply to: the WhatsApp ID as it is, or the digits of the phone number. */
export function whatsAppAddress(value: string): string {
  const trimmed = value.trim();
  return isWhatsAppUserId(trimmed) ? trimmed : trimmed.replace(/\D/g, "");
}

export interface InboundWhatsAppMessage {
  id: string;
  /** Phone number in digits, or a WhatsApp user ID when the person hides the number. */
  from: string;
  text: string;
  kind: "text" | "audio" | "media";
}

export interface WhatsAppStatusUpdate {
  id: string;
  status: "accepted_by_gateway" | "delivered" | "failed";
  error?: string;
  errorCode?: string;
}

function safeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

/** Only Meta knows the app secret, so a valid signature proves that the request came from Meta and was not changed. */
export function isValidMetaSignature(rawBody: string, header: string | null, secret: string | undefined): boolean {
  if (!secret?.trim() || !header?.startsWith("sha256=")) return false;
  return safeEqual(header, `sha256=${createHmac("sha256", secret.trim()).update(rawBody, "utf8").digest("hex")}`);
}

/** Returns the challenge that Meta expects when the webhook address is saved, or null when the token is wrong. */
export function metaHandshake(params: URLSearchParams, verifyToken: string | undefined): string | null {
  const challenge = params.get("hub.challenge");
  if (!verifyToken?.trim() || params.get("hub.mode") !== "subscribe" || !challenge) return null;
  return safeEqual(params.get("hub.verify_token") ?? "", verifyToken.trim()) ? challenge : null;
}

type MetaMessage = {
  id?: string;
  from?: string;
  from_user_id?: string;
  type?: string;
  text?: { body?: string };
  button?: { text?: string };
  interactive?: { button_reply?: { title?: string }; list_reply?: { title?: string } };
  image?: { caption?: string };
  document?: { caption?: string };
  video?: { caption?: string };
};
type MetaStatus = { id?: string; status?: string; errors?: Array<{ code?: number; title?: string; message?: string }> };
type MetaPayload = {
  object?: string;
  entry?: Array<{ changes?: Array<{ value?: { metadata?: { phone_number_id?: string }; messages?: MetaMessage[]; statuses?: MetaStatus[] } }> }>;
};

/** Deleted or edited messages, reactions and system notices are not questions, so they never get an answer. */
const SILENT_TYPES = new Set(["revoke", "reaction", "system", "unsupported", "ephemeral", "request_welcome", "edit"]);
const STATUS_MAP: Record<string, WhatsAppStatusUpdate["status"]> = {
  sent: "accepted_by_gateway",
  delivered: "delivered",
  read: "delivered",
  failed: "failed",
};

export function parseMetaWebhook(body: unknown, phoneNumberId: string | undefined): { messages: InboundWhatsAppMessage[]; statuses: WhatsAppStatusUpdate[] } {
  const messages: InboundWhatsAppMessage[] = [];
  const statuses: WhatsAppStatusUpdate[] = [];
  const payload = body as MetaPayload | null;
  if (payload?.object !== "whatsapp_business_account" || !Array.isArray(payload.entry)) return { messages, statuses };
  for (const entry of payload.entry) {
    for (const change of entry.changes ?? []) {
      const value = change.value;
      // Another number on the same account has its own assistant.
      if (!value || (phoneNumberId && value.metadata?.phone_number_id !== phoneNumberId.trim())) continue;
      for (const m of value.messages ?? []) {
        if (m.type && SILENT_TYPES.has(m.type)) continue;
        const from = whatsAppAddress(m.from || m.from_user_id || "");
        if (!m.id || !from) {
          console.error(`[whatsapp-webhook] a message had no sender and was skipped (type: ${m.type ?? "unknown"})`);
          continue;
        }
        const text = m.text?.body ?? m.button?.text ?? m.interactive?.button_reply?.title ?? m.interactive?.list_reply?.title
          ?? m.image?.caption ?? m.document?.caption ?? m.video?.caption ?? "";
        const kind = m.type === "audio" ? "audio" : text.trim() ? "text" : "media";
        messages.push({ id: m.id, from, text: text.trim(), kind });
      }
      for (const s of value.statuses ?? []) {
        const status = s.status ? STATUS_MAP[s.status] : undefined;
        if (!s.id || !status) continue;
        const error = s.errors?.[0];
        statuses.push({
          id: s.id,
          status,
          ...(error ? { error: (error.message || error.title || "Delivery failed").slice(0, 300), errorCode: String(error.code ?? "") } : {}),
        });
      }
    }
  }
  return { messages, statuses };
}
