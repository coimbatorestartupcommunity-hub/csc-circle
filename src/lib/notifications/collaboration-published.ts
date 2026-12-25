import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { read } from "@/lib/supabase/read";
import { enqueueWhatsAppNotification } from "@/lib/notifications/whatsapp-outbox";
import { buildCollaborationPublishedMessage } from "@/lib/notifications/whatsapp-event-messages";
import { getSubsystemMaintenanceConfig } from "@/lib/services/system-settings";
import { phoneKey } from "@/lib/phone/key";

/**
 * Tells the people who attended an event that its collaboration page is online. Only checked-in attendees are told, and
 * each number gets it once per collaboration: the outbox refuses a second message with the same key.
 */
export async function notifyAttendeesOfCollaboration(input: { id: string; slug: string; title: string; eventId: string }): Promise<number> {
  const subsystems = await getSubsystemMaintenanceConfig();
  if (subsystems.messagingAutomations?.paused) return 0;

  const admin = createAdminClient();
  const { data: attendees, error } = await admin
    .from("event_registrations")
    .select("attendee_name,user_id,paid_registration_id")
    .eq("event_id", input.eventId)
    .eq("attendance", "checked_in");
  if (error || !attendees?.length) return 0;

  const paidIds = attendees.flatMap((a) => (a.paid_registration_id ? [a.paid_registration_id] : []));
  const userIds = attendees.flatMap((a) => (a.user_id ? [a.user_id] : []));
  // The bookings hold the consent. When they cannot be read, nobody is messaged.
  const [paid, profiles] = await Promise.all([
    paidIds.length ? read(admin.from("paid_event_registrations").select("id,whatsapp,consent_contact").in("id", paidIds)) : [],
    userIds.length ? read(admin.from("profiles").select("id,full_name,whatsapp").in("id", userIds)) : [],
  ]);
  const paidById = new Map(paid.map((p) => [p.id, p]));
  const profileById = new Map(profiles.map((p) => [p.id, p]));

  let sent = 0;
  const seen = new Set<string>();
  for (const attendee of attendees) {
    const booking = attendee.paid_registration_id ? paidById.get(attendee.paid_registration_id) : undefined;
    // Someone who did not agree to be contacted when booking is left out.
    if (booking && !booking.consent_contact) continue;
    const profile = attendee.user_id ? profileById.get(attendee.user_id) : undefined;
    const phone = phoneKey(booking?.whatsapp || profile?.whatsapp);
    if (phone.length < 11 || seen.has(phone)) continue;
    seen.add(phone);
    const name = attendee.attendee_name?.trim() || profile?.full_name?.trim() || "there";
    const result = await enqueueWhatsAppNotification({
      recipientPhone: phone,
      text: buildCollaborationPublishedMessage({ name, title: input.title, slug: input.slug }),
      messageType: "CollaborationPublished",
      name,
      templateName: "csc_event_recap",
      templateVariables: [name, input.title],
      templateButtonParameter: input.slug,
      idempotencyKey: `collaboration-${input.id}-${phone}`,
    });
    if (result.delivered) sent++;
  }
  return sent;
}
