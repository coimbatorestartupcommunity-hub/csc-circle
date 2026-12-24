import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/database.types";
import { queueBookingEmails } from "@/lib/events/booking-emails";

type OrderRow = Database["public"]["Tables"]["event_payment_orders"]["Row"];

export type ConfirmResult =
  | { ok: true }
  /** `refused`: a rule said no (for example a full event), so trying again changes nothing. Otherwise something was briefly unavailable. */
  | { ok: false; error: string; refused: boolean };

/**
 * Turns a paid order into a booking. One database call checks the seats and creates the registration with a pass for every
 * person, or changes nothing at all.
 */
export async function confirmPaidOrder(
  admin: SupabaseClient<Database>,
  order: OrderRow,
  evidenceId: string,
  notes: string,
): Promise<ConfirmResult> {
  const { data, error } = await admin.rpc("csc_fulfill_confirmed_payment", {
    p_order_id: order.id,
    p_evidence_id: evidenceId,
    p_matched_by: "automated_worker",
    p_notes: notes,
  });
  // P0001 is a refusal by the function itself, class 23 a broken rule of a table.
  if (error) return { ok: false, error: error.message, refused: error.code === "P0001" || /^23/.test(error.code ?? "") };
  const booking = data as { ok?: boolean; paid_registration_id?: string } | null;
  if (!booking?.ok || !booking.paid_registration_id) return { ok: false, error: "The booking could not be saved.", refused: false };

  await queueTicketEmails(admin, order, booking.paid_registration_id);
  return { ok: true };
}

/** The tickets by email, and the alert to the administrators. */
export async function queueTicketEmails(admin: SupabaseClient<Database>, order: OrderRow, bookingId: string): Promise<void> {
  const { data: event } = await admin.from("events").select("title").eq("id", order.event_id).maybeSingle();
  await queueBookingEmails(admin, bookingId, {
    key: `paid-order-admin-${order.id}`,
    payload: {
      eventTitle: event?.title ?? "CSC Circle Event",
      reference: order.order_reference,
      name: order.full_name,
      email: order.email,
      phone: order.whatsapp,
      totalAmountPaid: Number(order.amount_paise) / 100,
      attendeeCount: order.attendee_count,
      status: "confirmed",
    },
  });
}
