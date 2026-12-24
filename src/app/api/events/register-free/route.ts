import { NextRequest, NextResponse } from "next/server";
import { isSafeOrigin } from "@/lib/auth/http";
import { queueBookingEmails } from "@/lib/events/booking-emails";
import { readRegistrant } from "@/lib/events/registrant";
import { noSeatsMessage } from "@/lib/events/seats";
import { groupDetails, tidyName } from "@/lib/finance/attendees";
import { bookingPauseReason } from "@/lib/services/system-settings";
import { dispatchTeamWhatsAppAlert } from "@/lib/services/team-alerts";
import { createAdminClient } from "@/lib/supabase/admin";

type Answer = { ok: boolean; already?: boolean; reason?: string; limit?: number; left?: number; pass_id?: string; reference?: string; booking_id?: string };

const refuse = (error: string, status: number, headers?: Record<string, string>) =>
  NextResponse.json({ ok: false, error }, { status, headers: { "Cache-Control": "no-store", ...headers } });

/** Registers the signed-in person, and the people they bring along, for a free event. Everyone gets their own entry pass by email. */
export async function POST(request: NextRequest) {
  if (!isSafeOrigin(request)) return refuse("Invalid request origin.", 403);
  try {
    const paused = await bookingPauseReason("free");
    if (paused) return NextResponse.json({ ok: false, error: paused, maintenance: true }, { status: 503 });

    const admin = createAdminClient();
    const checked = await readRegistrant(request, admin, "free-event-registration");
    if (!checked.ok) return refuse(checked.error, checked.status, checked.retryAfter ? { "Retry-After": String(checked.retryAfter) } : undefined);
    const { userId, data, invited } = checked.registrant;
    const others = data.additionalAttendees ?? [];
    const group = groupDetails(others, data.notes);
    const { data: result, error } = await admin.rpc("csc_register_for_free_event", {
      p_event_id: data.eventId,
      p_user_id: userId,
      p_booking: {
        full_name: tidyName(data.fullName),
        email: data.email,
        whatsapp: data.whatsapp,
        organization: data.organization,
        role: data.role,
        referral_source: data.referralSource || null,
        additional_attendee_names: group.names ?? null,
        notes: group.notes ?? null,
        consent_contact: data.consentContact,
        invited,
        others: others.map((person) => ({ name: tidyName(person.fullName), email: person.email })),
      },
    });
    if (error) {
      console.error("[events] free registration not saved:", error.message);
      return refuse("Your registration could not be saved. Please try again.", 503);
    }

    const answer = result as Answer;
    if (!answer.ok) {
      if (answer.reason === "not_found") return refuse("Event not found.", 404);
      if (answer.reason === "paid") return refuse("This event has an entry fee. Please book your ticket on the event page.", 409);
      if (answer.reason === "too_many") return refuse(`One person can book up to ${answer.limit} ${answer.limit === 1 ? "seat" : "seats"} for this event.`, 422);
      if (answer.reason === "full") return refuse(noSeatsMessage(answer.left ?? 0), 409);
      return refuse("Registration is not open for this event.", 409);
    }

    const passHref = `/profile/events/${answer.pass_id}`;
    if (answer.already || !answer.booking_id) {
      return NextResponse.json({ ok: true, alreadyRegistered: true, reference: answer.reference, passHref, message: "You are already registered for this event. Your entry pass is ready." });
    }

    const { data: event } = await admin.from("events").select("title,format").eq("id", data.eventId).maybeSingle();
    const eventTitle = event?.title ?? "CSC event";
    await queueBookingEmails(admin, answer.booking_id, {
      key: `free-registration-admin-${answer.booking_id}`,
      payload: { eventTitle, name: tidyName(data.fullName), reference: answer.reference ?? "", email: data.email, phone: data.whatsapp, status: "confirmed", attendeeCount: data.attendeeCount },
    });
    void dispatchTeamWhatsAppAlert({
      type: "event_rsvp",
      title: "New event registration",
      fields: { Event: eventTitle, Name: tidyName(data.fullName), Email: data.email, WhatsApp: data.whatsapp, Company: data.organization, Role: data.role, Seats: data.attendeeCount },
      actionUrl: `https://csc.logicintelligencetechnologies.in/admin/events/${data.eventId}/registrations`,
    }).catch(() => undefined);

    return NextResponse.json({
      ok: true,
      reference: answer.reference,
      passHref,
      attendeeCount: data.attendeeCount,
      message: event?.format === "offline"
        ? "Your registration is confirmed. Your QR entry pass is on its way to your email."
        : "Your registration is confirmed. Your QR entry pass, with the check-in link for the online meeting, is on its way to your email.",
    });
  } catch (error) {
    console.error("[events] free registration failed:", error instanceof Error ? error.message : error);
    return refuse("Your registration could not be saved. Please try again.", 500);
  }
}
