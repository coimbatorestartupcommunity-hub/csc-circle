import { after, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { routeInboundWhatsAppMessage } from "@/lib/services/whatsapp-inbound-router";
import { showTyping } from "@/lib/services/whatsapp-gateway";
import { getSubsystemMaintenanceConfig } from "@/lib/services/system-settings";
import { isValidMetaSignature, metaHandshake, parseMetaWebhook, type InboundWhatsAppMessage, type WhatsAppStatusUpdate } from "@/lib/whatsapp/meta-webhook";
import { isWhatsAppPaused } from "@/lib/whatsapp/pause";
import { WHATSAPP_SENDING_ENABLED } from "@/lib/whatsapp/sending";

const UNIQUE_VIOLATION = "23505";
const FLOOD_LIMIT = 30;
const FLOOD_WINDOW_MS = 10 * 60_000;

/**
 * Saves the message. Meta repeats a delivery when it is unsure we received it, and the unique key makes the
 * second copy fail here, on every server instance, so nobody gets the same answer twice.
 */
async function claimMessage(message: InboundWhatsAppMessage): Promise<boolean> {
  const { error } = await createAdminClient().from("whatsapp_message_outbox").insert({
    contact_id: "00000000-0000-0000-0000-000000000000",
    recipient_phone: message.from,
    recipient_chat_id: `${message.from}@c.us`,
    message_type: "inbound_user_message",
    message_payload: { text: message.text, kind: message.kind, messageId: message.id, receivedAt: new Date().toISOString() },
    status: "delivered",
    idempotency_key: `inbound-${message.id}`,
  });
  if (!error) return true;
  if (error.code !== UNIQUE_VIOLATION) console.error(`[whatsapp-webhook] could not save a message: ${error.code}`);
  return false;
}

/** True when one number sends far more than a person would type. Those messages are saved but not answered. */
async function isFlooding(phone: string): Promise<boolean> {
  const { count } = await createAdminClient()
    .from("whatsapp_message_outbox")
    .select("id", { count: "exact", head: true })
    .eq("recipient_phone", phone)
    .eq("message_type", "inbound_user_message")
    .gte("created_at", new Date(Date.now() - FLOOD_WINDOW_MS).toISOString());
  return (count ?? 0) > FLOOD_LIMIT;
}

async function answer(message: InboundWhatsAppMessage): Promise<void> {
  if (!(await claimMessage(message))) return;
  if (await isWhatsAppPaused()) return;
  if (await isFlooding(message.from)) return;
  const { whatsappBot } = await getSubsystemMaintenanceConfig();
  if (whatsappBot.paused) return;
  await showTyping(message.id);
  await routeInboundWhatsAppMessage({
    phone: message.from,
    text: message.text,
    messageId: message.id,
    isAudio: message.kind === "audio",
    isMedia: message.kind === "media",
  });
}

async function saveStatus(update: WhatsAppStatusUpdate): Promise<void> {
  const now = new Date().toISOString();
  let query = createAdminClient()
    .from("whatsapp_message_outbox")
    .update({
      status: update.status,
      updated_at: now,
      ...(update.status === "failed" ? { failed_at: now, last_error_message: update.error ?? "Delivery failed", last_error_code: update.errorCode ?? null } : {}),
    })
    .eq("openwa_message_id", update.id);
  // "Sent" can arrive after "delivered"; it must not move the message backwards.
  if (update.status === "accepted_by_gateway") query = query.eq("status", "pending");
  const { error } = await query;
  if (error) console.error(`[whatsapp-webhook] could not save a delivery update: ${error.code}`);
}

/** Receives messages and delivery updates from Meta's WhatsApp Cloud API. */
export async function POST(request: Request) {
  const rawBody = await request.text();
  if (!isValidMetaSignature(rawBody, request.headers.get("x-hub-signature-256"), process.env.META_APP_SECRET)) {
    return NextResponse.json({ error: "Invalid signature" }, { status: 401 });
  }
  let body: unknown;
  try {
    body = JSON.parse(rawBody);
  } catch {
    return NextResponse.json({ error: "Invalid payload" }, { status: 400 });
  }
  const { messages, statuses } = parseMetaWebhook(body, process.env.WHATSAPP_PHONE_NUMBER_ID);

  // Meta expects a quick reply, so the work continues after the response is sent.
  after(async () => {
    const work = [...statuses.map(saveStatus), ...(WHATSAPP_SENDING_ENABLED ? messages.map(answer) : [])];
    for (const result of await Promise.allSettled(work)) {
      if (result.status === "rejected") console.error("[whatsapp-webhook] processing failed:", result.reason instanceof Error ? result.reason.message : "unknown error");
    }
  });
  return NextResponse.json({ status: "ok" });
}

/** Meta calls this once when the webhook address is saved. */
export async function GET(request: Request) {
  const challenge = metaHandshake(new URL(request.url).searchParams, process.env.WHATSAPP_VERIFY_TOKEN);
  if (!challenge) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  return new Response(challenge, { headers: { "Content-Type": "text/plain" } });
}
