import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/database.types";

export const PAYMENTS_CLOSED_MESSAGE = "Payments for this event are closed.";

/**
 * True once an admin has closed an event's payments. No new checkout is opened after that; a payment made earlier is
 * still recorded when its notification arrives. If the setting cannot be read, the checkout stays shut rather than
 * taking money for an event that may be closed.
 */
export async function areEventPaymentsClosed(admin: SupabaseClient<Database>, eventId: string): Promise<boolean> {
  const { data, error } = await admin
    .from("event_finance_settings" as never)
    .select("closed_at")
    .eq("event_id", eventId)
    .maybeSingle();
  if (error) {
    console.error("[payments] could not read whether payments are closed:", error.message);
    throw new Error("Could not check whether payments are open.");
  }
  return Boolean((data as { closed_at: string | null } | null)?.closed_at);
}
