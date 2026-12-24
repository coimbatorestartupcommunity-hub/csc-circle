import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/database.types";

/** A checkout that was opened in the last minutes keeps its seats, so two people cannot pay for the same last seat. */
const CHECKOUT_HOLDS_SEAT_MS = 15 * 60 * 1000;

type SeatEvent = { id: string; capacity: number | null };

/** Seats that are still free, or null when the event has no limit. Throws when the answer cannot be read. */
export async function seatsLeft(admin: SupabaseClient<Database>, event: SeatEvent): Promise<number | null> {
  if (event.capacity == null) return null;
  const { count, error } = await admin
    .from("event_registrations")
    .select("id", { count: "exact", head: true })
    .eq("event_id", event.id)
    .in("status", ["confirmed", "checked_in"]);
  if (error || count === null) throw new Error(`Seats could not be counted: ${error?.message ?? "no answer"}`);
  return Math.max(0, event.capacity - count);
}

/** Seats somebody is paying for right now. The person's own open checkout does not count. */
export async function seatsHeldByCheckouts(admin: SupabaseClient<Database>, eventId: string, exceptEmail: string): Promise<number> {
  const now = Date.now();
  const { data, error } = await admin
    .from("event_payment_orders")
    .select("attendee_count")
    .eq("event_id", eventId)
    .in("status", ["pending", "processing"])
    .neq("email", exceptEmail)
    .gt("expires_at", new Date(now).toISOString())
    .gt("created_at", new Date(now - CHECKOUT_HOLDS_SEAT_MS).toISOString())
    .limit(500);
  if (error) throw new Error(`Open checkouts could not be read: ${error.message}`);
  return data.reduce((sum, order) => sum + order.attendee_count, 0);
}

/** "All seats for this event are taken." or "Only 2 seats are left for this event." */
export function noSeatsMessage(left: number): string {
  return left > 0 ? `Only ${left} ${left === 1 ? "seat is" : "seats are"} left for this event.` : "All seats for this event are taken.";
}
