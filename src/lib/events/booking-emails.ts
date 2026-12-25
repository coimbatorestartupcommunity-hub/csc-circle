import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Json } from "@/lib/supabase/database.types";
import { read } from "@/lib/supabase/read";
import { ensureEventPassEmail } from "@/lib/admin/event-pass-email";
import { scheduleNotificationDelivery } from "@/lib/notifications/schedule";

/**
 * After a booking, free or paid: the entry pass for every person on it, and one alert to the administrators. Each email is
 * queued only once, so this can run again whenever a payment is reported again. A failure here never undoes the booking.
 */
export async function queueBookingEmails(
  admin: SupabaseClient<Database>,
  bookingId: string,
  alert: { key: string; payload: { [key: string]: Json } },
): Promise<void> {
  try {
    const passes = await read(admin.from("event_registrations").select("id").eq("paid_registration_id", bookingId));
    for (const pass of passes) await ensureEventPassEmail(admin, pass.id);
    const { error } = await admin.from("notifications").insert({
      type: "email",
      channel: "email",
      audience: "admin",
      template_key: "EventRSVPAdminAlert",
      status: "queued",
      payload: alert.payload,
      dedupe_key: alert.key,
    });
    if (error && error.code !== "23505") console.error("[bookings] the administrators were not emailed:", error.message);
    scheduleNotificationDelivery();
  } catch (error) {
    console.error("[bookings] the pass emails were not queued:", error instanceof Error ? error.message : error);
  }
}
