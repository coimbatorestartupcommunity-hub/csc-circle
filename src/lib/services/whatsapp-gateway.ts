import "server-only";
import { WHATSAPP_SENDING_ENABLED } from "@/lib/whatsapp/sending";
import { isWhatsAppUserId, whatsAppAddress } from "@/lib/whatsapp/meta-webhook";
import { isWhatsAppPaused } from "@/lib/whatsapp/pause";

/**
 * The single place that sends WhatsApp messages. It talks directly to Meta's WhatsApp Cloud API.
 * Needs WHATSAPP_ACCESS_TOKEN and WHATSAPP_PHONE_NUMBER_ID.
 */

export const NO_PROVIDER_CODE = "NO_PROVIDER";
const GRAPH_URL = "https://graph.facebook.com/v23.0";
/** Meta rejects text bodies above 4096 characters. */
const MAX_TEXT_LENGTH = 4096;

export interface WhatsAppSendResult {
  success: boolean;
  message?: string;
  code?: string | number;
  /** Meta's message id (wamid). Delivery updates arrive later with the same id. */
  messageId?: string;
}

export interface WhatsAppTemplateHeader {
  type: "text" | "image" | "document" | "video";
  text?: string;
  image?: { link: string };
  document?: { link: string; filename?: string };
}

export interface SendWhatsAppTemplateOptions {
  recipientPhone: string;
  templateName: string;
  languageCode?: string;
  bodyParameters?: string[];
  headerParameter?: WhatsAppTemplateHeader;
  /** Text for the first URL/copy-code button (Meta authentication templates need the code here too). */
  buttonParameter?: string;
}

export function isWhatsAppConfigured(): boolean {
  return Boolean(process.env.WHATSAPP_ACCESS_TOKEN?.trim() && process.env.WHATSAPP_PHONE_NUMBER_ID?.trim());
}

const TEMPLATE_LIST_TTL_MS = 10 * 60_000;
let approvedTemplates: { names: Set<string>; readAt: number } | null = null;

/**
 * True when Meta has approved the template. The list is read from Meta and kept for 10 minutes, so a template is used
 * soon after approval without a redeploy. WHATSAPP_APPROVED_TEMPLATES (comma separated) is used when Meta cannot be asked.
 */
export async function isTemplateApproved(name: string): Promise<boolean> {
  const fromEnv = () => (process.env.WHATSAPP_APPROVED_TEMPLATES ?? "").split(",").map((n) => n.trim()).includes(name);
  const account = process.env.WHATSAPP_BUSINESS_ACCOUNT_ID?.trim();
  const token = process.env.WHATSAPP_ACCESS_TOKEN?.trim();
  if (!account || !token) return fromEnv();
  if (!approvedTemplates || Date.now() - approvedTemplates.readAt > TEMPLATE_LIST_TTL_MS) {
    try {
      const res = await fetch(`${GRAPH_URL}/${account}/message_templates?status=APPROVED&fields=name&limit=100`, {
        headers: { Authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(5_000),
      });
      const body = (await res.json()) as { data?: { name: string }[] };
      if (!res.ok || !Array.isArray(body.data)) throw new Error(`Meta answered with status ${res.status}`);
      approvedTemplates = { names: new Set(body.data.map((t) => t.name)), readAt: Date.now() };
    } catch (error) {
      console.warn("[whatsapp] The template list could not be read:", error instanceof Error ? error.message : "unknown");
      return approvedTemplates ? approvedTemplates.names.has(name) : fromEnv();
    }
  }
  return approvedTemplates.names.has(name);
}

async function callMeta(payload: Record<string, unknown>): Promise<WhatsAppSendResult> {
  if (!WHATSAPP_SENDING_ENABLED || !isWhatsAppConfigured()) {
    return { success: false, code: NO_PROVIDER_CODE, message: "WhatsApp is not connected." };
  }
  if (await isWhatsAppPaused()) {
    return { success: false, code: "PAUSED", message: "WhatsApp is paused by the admin lock." };
  }
  try {
    const res = await fetch(`${GRAPH_URL}/${process.env.WHATSAPP_PHONE_NUMBER_ID!.trim()}/messages`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${process.env.WHATSAPP_ACCESS_TOKEN!.trim()}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ messaging_product: "whatsapp", recipient_type: "individual", ...payload }),
      signal: AbortSignal.timeout(10_000),
    });
    const data = (await res.json().catch(() => null)) as {
      messages?: Array<{ id?: string }>;
      error?: { code?: number; message?: string };
    } | null;
    const messageId = data?.messages?.[0]?.id;
    if (res.ok && messageId) return { success: true, messageId };
    return {
      success: false,
      code: data?.error?.code ?? res.status,
      message: (data?.error?.message ?? `Meta answered with status ${res.status}`).slice(0, 300),
    };
  } catch (error) {
    return { success: false, code: "NETWORK", message: error instanceof Error ? error.message : "Meta could not be reached." };
  }
}

/** Meta takes a phone number in "to" and a WhatsApp user ID in "recipient". */
function recipientField(address: string): { to: string } | { recipient: string } {
  const value = whatsAppAddress(address);
  return isWhatsAppUserId(value) ? { recipient: value } : { to: value };
}

export async function sendWhatsAppTextMessage(options: { recipientPhone: string; text: string }): Promise<WhatsAppSendResult> {
  const body = options.text.length > MAX_TEXT_LENGTH ? `${options.text.slice(0, MAX_TEXT_LENGTH - 1)}…` : options.text;
  return callMeta({
    ...recipientField(options.recipientPhone),
    type: "text",
    text: { preview_url: false, body },
  });
}

/** Meta refuses template values that contain line breaks, tabs or long runs of spaces. */
const templateText = (value: string) => ({ type: "text", text: value.replace(/\s+/g, " ").trim() || "-" });

export async function sendWhatsAppTemplate(options: SendWhatsAppTemplateOptions): Promise<WhatsAppSendResult> {
  const components: Record<string, unknown>[] = [];
  const header = options.headerParameter;
  if (header) {
    components.push({
      type: "header",
      parameters: [header.type === "text" ? templateText(header.text ?? "") : { type: header.type, [header.type]: header.type === "image" ? header.image : header.document }],
    });
  }
  if (options.bodyParameters?.length) {
    components.push({ type: "body", parameters: options.bodyParameters.map(templateText) });
  }
  if (options.buttonParameter) {
    components.push({ type: "button", sub_type: "url", index: "0", parameters: [templateText(options.buttonParameter)] });
  }
  return callMeta({
    ...recipientField(options.recipientPhone),
    type: "template",
    template: { name: options.templateName, language: { code: options.languageCode ?? "en" }, components },
  });
}

/** Marks the person's message as read and shows "typing…" while the answer is prepared. Never throws. */
export async function showTyping(messageId: string): Promise<void> {
  if (!WHATSAPP_SENDING_ENABLED || !isWhatsAppConfigured()) return;
  await fetch(`${GRAPH_URL}/${process.env.WHATSAPP_PHONE_NUMBER_ID!.trim()}/messages`, {
    method: "POST",
    headers: { Authorization: `Bearer ${process.env.WHATSAPP_ACCESS_TOKEN!.trim()}`, "Content-Type": "application/json" },
    body: JSON.stringify({ messaging_product: "whatsapp", status: "read", message_id: messageId, typing_indicator: { type: "text" } }),
    signal: AbortSignal.timeout(5_000),
  }).catch(() => null);
}
