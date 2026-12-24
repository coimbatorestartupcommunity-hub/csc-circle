import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { CSC_WHATSAPP_FOOTER, enqueueWhatsAppNotification } from "@/lib/notifications/whatsapp-outbox";
import { displayPhone } from "@/lib/phone/key";
import { isWhatsAppUserId } from "@/lib/whatsapp/meta-webhook";

/**
 * Support requests that people send on WhatsApp ("/support"). Each person has one open request with everything they wrote
 * and every answer from the organising team, until an administrator marks it as done or deletes it.
 */

export interface SupportMessage {
  from: "person" | "team";
  text: string;
  at: string;
  /** The administrator who answered. */
  by?: string;
  /** How far the answer got on WhatsApp. */
  delivery?: "sent" | "delivered" | "failed";
}

export interface SupportRequest {
  id: string;
  name: string | null;
  /** "+91 98765 43210", or "Number hidden" for people who use a WhatsApp username. */
  sender: string;
  done: boolean;
  createdAt: string;
  updatedAt: string;
  messages: SupportMessage[];
}

type StoredMessage = { from?: unknown; text?: unknown; at?: unknown; by?: unknown; message?: unknown };

export function supportSender(phone: string): string {
  return isWhatsAppUserId(phone) ? "Number hidden" : displayPhone(phone);
}

/** Saves what a person wrote in their open request, and opens a request when there is none. False when it was not saved. */
export async function saveSupportMessage(phone: string, text?: string): Promise<boolean> {
  try {
    const { error } = await createAdminClient().rpc("csc_save_support_message", { p_phone: phone, p_text: text ?? undefined });
    if (error) console.error("[support-requests] a request was not saved:", error.message);
    return !error;
  } catch (error) {
    console.error("[support-requests] a request was not saved:", error instanceof Error ? error.message : "unknown error");
    return false;
  }
}

export async function hasOpenSupportRequest(phone: string): Promise<boolean> {
  const { data, error } = await createAdminClient().from("csc_agent_support_tickets").select("id").eq("sender_phone", phone).eq("status", "open").limit(1);
  return !error && Boolean(data?.length);
}

function deliveryOf(status: string | undefined): SupportMessage["delivery"] {
  if (status === "delivered") return "delivered";
  return status === "failed" || status === "cancelled" ? "failed" : "sent";
}

/** Open requests first, then the finished ones, newest first. Null when they could not be read. */
export async function loadSupportRequests(limit = 40): Promise<{ requests: SupportRequest[]; openCount: number } | null> {
  const admin = createAdminClient();
  const [open, list] = await Promise.all([
    admin.from("csc_agent_support_tickets").select("id", { count: "exact", head: true }).eq("status", "open"),
    admin
      .from("csc_agent_support_tickets")
      .select("id, sender_phone, user_id, status, conversation_history, created_at, updated_at")
      .order("status")
      .order("updated_at", { ascending: false })
      .limit(limit),
  ]);
  if (open.error || list.error) {
    console.error("[support-requests] could not be loaded:", (open.error ?? list.error)?.message);
    return null;
  }
  const rows = (list.data ?? []).map((row) => ({ ...row, stored: Array.isArray(row.conversation_history) ? (row.conversation_history as StoredMessage[]) : [] }));
  const userIds = [...new Set(rows.flatMap((r) => (r.user_id ? [r.user_id] : [])))];
  const messageIds = rows.flatMap((r) => r.stored.flatMap((m) => (typeof m.message === "string" ? [m.message] : []))).slice(-200);
  const [people, sent] = await Promise.all([
    userIds.length ? admin.from("profiles").select("id, full_name").in("id", userIds) : null,
    messageIds.length ? admin.from("whatsapp_message_outbox").select("id, status").in("id", messageIds) : null,
  ]);
  const names = new Map((people?.data ?? []).map((p) => [p.id, p.full_name?.trim() || null]));
  const states = new Map((sent?.data ?? []).map((m) => [m.id, m.status]));
  return {
    openCount: open.count ?? 0,
    requests: rows.map((row) => ({
      id: row.id,
      name: (row.user_id && names.get(row.user_id)) || null,
      sender: supportSender(row.sender_phone),
      done: row.status !== "open",
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      messages: row.stored.flatMap((m): SupportMessage[] => {
        if (typeof m.text !== "string" || typeof m.at !== "string") return [];
        if (m.from !== "team") return [{ from: "person", text: m.text, at: m.at }];
        return [{ from: "team", text: m.text, at: m.at, ...(typeof m.by === "string" ? { by: m.by } : {}), delivery: deliveryOf(typeof m.message === "string" ? states.get(m.message) : undefined) }];
      }),
    })),
  };
}

export type SupportActionResult = { error: string; status: number } | { error: null; message: string };

const DAY_MS = 24 * 3_600_000;
const NOT_FOUND: SupportActionResult = { error: "This request no longer exists. Refresh the page.", status: 404 };
const TRY_AGAIN = "This could not be saved. Please try again in a moment.";

/** Sends the team's answer to the person's WhatsApp. It is added to the request only when WhatsApp accepted it. */
export async function answerSupportRequest(id: string, answer: string, adminName: string): Promise<SupportActionResult> {
  const admin = createAdminClient();
  const { data: row, error } = await admin
    .from("csc_agent_support_tickets")
    .select("id, sender_phone, user_id, status, conversation_history, created_at")
    .eq("id", id)
    .maybeSingle();
  if (error) return { error: "The request could not be read, so nothing was sent. Please try again.", status: 500 };
  if (!row) return NOT_FOUND;
  if (row.status !== "open") return { error: "This request is marked as done. Reopen it to answer.", status: 409 };

  const written = (Array.isArray(row.conversation_history) ? (row.conversation_history as StoredMessage[]) : [])
    .flatMap((m) => (m.from !== "team" && typeof m.at === "string" ? [Date.parse(m.at)] : []));
  const profile = row.user_id ? await admin.from("profiles").select("full_name").eq("id", row.user_id).maybeSingle() : null;
  const name = profile?.data?.full_name?.trim() || null;
  const sent = await enqueueWhatsAppNotification({
    recipientPhone: row.sender_phone,
    text: `💬 *Reply from the CSC organising team*\n\n${answer}\n\nYou can answer here in this chat.\n\n${CSC_WHATSAPP_FOOTER}`,
    messageType: "support_reply",
    name: name ?? undefined,
    preferText: true,
    chatOpen: Date.now() - Math.max(Date.parse(row.created_at), ...written) < DAY_MS,
    // Template values may not contain line breaks.
    templateName: "csc_support_reply",
    templateVariables: [name ?? "there", answer.replace(/\s+/g, " ")],
  });
  if (!sent.delivered) {
    if (sent.code === "PAUSED") return { error: "WhatsApp is paused, so nothing was sent. Release the pause first.", status: 503 };
    if (sent.code === "NO_OPEN_CHAT") {
      return { error: "Not sent. This person last wrote more than 24 hours ago, and WhatsApp allows a free answer only within 24 hours. Please call or email instead.", status: 409 };
    }
    console.error("[support-requests] an answer was not sent:", sent.reason ?? sent.error ?? "unknown reason");
    return { error: `Not sent. ${sent.reason ?? "WhatsApp did not accept the message."}`, status: 502 };
  }
  const saved = await admin.rpc("csc_save_support_reply", { p_request: id, p_text: answer, p_by: adminName, p_message: sent.outboxId });
  if (saved.error || !saved.data) {
    console.error("[support-requests] a sent answer was not saved:", saved.error?.message ?? "request not found");
    return { error: "Your answer was sent on WhatsApp, but it could not be saved in this list. Please do not send it again.", status: 500 };
  }
  return { error: null, message: "Your answer was sent on WhatsApp." };
}

export async function setSupportRequestDone(id: string, done: boolean): Promise<SupportActionResult> {
  const { data, error } = await createAdminClient()
    .from("csc_agent_support_tickets")
    .update({ status: done ? "resolved" : "open", updated_at: new Date().toISOString() })
    .eq("id", id)
    .select("id");
  if (error?.code === "23505") return { error: "This person already has another open request. Use that one.", status: 409 };
  if (error) return { error: TRY_AGAIN, status: 500 };
  if (!data?.length) return NOT_FOUND;
  return { error: null, message: done ? "Marked as done." : "The request is open again." };
}

export async function deleteSupportRequest(id: string): Promise<SupportActionResult> {
  const { data, error } = await createAdminClient().from("csc_agent_support_tickets").delete().eq("id", id).select("id");
  if (error) return { error: "The request could not be deleted. Please try again in a moment.", status: 500 };
  if (!data?.length) return NOT_FOUND;
  return { error: null, message: "The request was deleted." };
}
