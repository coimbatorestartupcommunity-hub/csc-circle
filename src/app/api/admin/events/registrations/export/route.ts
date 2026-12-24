import { z } from "zod";
import { recordActivity, reservedAccess } from "@/lib/admin/reserved-access";
import { authResponse } from "@/lib/auth/http";
import { csvDateTime, csvPhone, csvResponse, fileDate } from "@/lib/csv";
import { listAttendees, notesWithoutPeople, ticketAmounts } from "@/lib/finance/attendees";
import { createAdminClient } from "@/lib/supabase/admin";

const STATUS: Record<string, string> = {
  pending_verification: "Waiting for payment", verified: "Confirmed", confirmed: "Confirmed", checked_in: "Checked in",
  rejected: "Not accepted", cancelled: "Cancelled", refunded: "Refunded", waitlisted: "Waiting list",
};
const words = (value: string | null) => STATUS[value ?? ""] ?? (value ?? "").replace(/_/g, " ").replace(/^./, (letter) => letter.toUpperCase());

/** Everyone registered for one event, one row per attendee. */
export async function GET(request: Request) {
  const { admin, refusal } = await reservedAccess("data.export");
  if (refusal) return refusal;
  const eventId = new URL(request.url).searchParams.get("event") ?? "";
  if (!z.uuid().safeParse(eventId).success) return authResponse({ error: "Event not found." }, 404);

  const db = createAdminClient();
  const [event, paid, others] = await Promise.all([
    db.from("events").select("title").eq("id", eventId).maybeSingle(),
    db.from("paid_event_registrations").select("created_at,full_name,email,whatsapp,organization,role,attendee_count,additional_attendee_names,referral_source,dietary_accessibility_notes,total_amount_paid,upi_transaction_ref,status,review_note").eq("event_id", eventId).order("created_at", { ascending: true }),
    // Older free registrations and people imported from a Google Form have no booking of their own.
    db.from("event_registrations").select("created_at,attendee_name,source_email,reference,status,source,payment").eq("event_id", eventId).is("paid_registration_id", null).or("and(source.eq.platform,payment.eq.not_required),source.eq.google_form_import").order("created_at", { ascending: true }),
  ]);
  const failed = event.error ?? paid.error ?? others.error;
  if (failed) {
    console.error("[registrations-export]", failed.message);
    return authResponse({ error: "The registrations could not be loaded. Please try again." }, 503);
  }
  if (!event.data) return authResponse({ error: "Event not found." }, 404);

  const rows = [
    ...(paid.data ?? []).flatMap((booking) => {
      const people = listAttendees(booking);
      const amounts = ticketAmounts(Math.round(Number(booking.total_amount_paid ?? 0) * 100), people.length);
      return people.map((person, i) => [
        csvDateTime(booking.created_at), `${i + 1} of ${people.length}`, person.name, person.email, csvPhone(person.phone), person.organization, i === 0 ? booking.role : "",
        i === 0 ? "" : booking.full_name, (amounts[i] / 100).toFixed(2), booking.upi_transaction_ref, words(booking.status), booking.referral_source, i === 0 ? notesWithoutPeople(booking.dietary_accessibility_notes) : "", booking.review_note,
      ]);
    }),
    ...(others.data ?? []).map((row) => [
      csvDateTime(row.created_at), "1 of 1", row.attendee_name, row.source_email, "", "", "", "", row.payment === "not_required" ? "0.00" : "", row.reference, words(row.status), "", "",
      row.source === "google_form_import" ? "Imported from a Google Form" : "",
    ]),
  ];
  await recordActivity(admin, "export.event_registrations", { type: "event", id: eventId }, { title: event.data.title, records: rows.length });
  return csvResponse(`CSC_Registrations_${event.data.title.slice(0, 60)}_${fileDate()}.csv`, [
    ["Registered On (India Time)", "Ticket", "Attendee", "Email", "WhatsApp", "Organisation", "Role", "Booked By", "Amount (INR)", "Reference", "Status", "Heard About the Event", "Dietary or Accessibility Notes", "Review Note"],
    ...rows,
  ]);
}
