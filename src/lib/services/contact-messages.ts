import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { readCount } from "@/lib/supabase/read";

/** Messages that people send with the form on the contact page. */
export interface ContactMessage {
  id: string;
  name: string;
  phone: string;
  message: string | null;
  /** The person agreed to be answered on WhatsApp. */
  whatsappConsent: boolean;
  createdAt: string;
  handledAt: string | null;
}

/** The row of the source "system" only belongs to the message queue. */
const table = () => createAdminClient().from("contact_submissions");

/** Saves a message from the contact page and returns its number. */
export async function saveContactMessage(input: { name: string; phone: string; chatId: string; message: string | null; whatsappConsent: boolean }): Promise<string> {
  const { data, error } = await table()
    .insert({
      name: input.name,
      phone: input.phone,
      phone_chat_id: input.chatId,
      inquiry: input.message,
      whatsapp_consent: input.whatsappConsent,
      consent_timestamp: input.whatsappConsent ? new Date().toISOString() : null,
      consent_notice_version: "2.0",
      source: "website_contact_form",
    })
    .select("id")
    .single();
  if (error || !data) throw new Error(error?.message ?? "no row was returned");
  return data.id;
}

/** The newest messages, the ones without an answer first. */
export async function loadContactMessages(limit = 200): Promise<ContactMessage[]> {
  const { data, error } = await table()
    .select("id,name,phone,inquiry,whatsapp_consent,created_at,handled_at")
    .neq("source", "system")
    .order("handled_at", { ascending: true, nullsFirst: true })
    .order("created_at", { ascending: false })
    .limit(limit);
  if (error) throw new Error(`Contact messages could not be loaded: ${error.message}`);
  return data.map((row) => ({
    id: row.id, name: row.name, phone: row.phone, message: row.inquiry, whatsappConsent: row.whatsapp_consent, createdAt: row.created_at, handledAt: row.handled_at,
  }));
}

export async function countOpenContactMessages(): Promise<number> {
  return readCount(table().select("id", { count: "exact", head: true }).neq("source", "system").is("handled_at", null));
}

/** Returns false when the message no longer exists. */
export async function setContactMessageHandled(id: string, handled: boolean, userId: string): Promise<boolean> {
  const { data, error } = await table()
    .update({ handled_at: handled ? new Date().toISOString() : null, handled_by: handled ? userId : null })
    .eq("id", id).neq("source", "system").select("id");
  if (error) throw new Error(error.message);
  return (data ?? []).length > 0;
}

export async function deleteContactMessage(id: string): Promise<boolean> {
  const { data, error } = await table().delete().eq("id", id).neq("source", "system").select("id");
  if (error) throw new Error(error.message);
  return (data ?? []).length > 0;
}
