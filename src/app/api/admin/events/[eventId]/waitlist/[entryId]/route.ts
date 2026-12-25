import { z } from "zod";
import { revalidatePath } from "next/cache";
import type { SupabaseClient } from "@supabase/supabase-js";
import { getAdminContext, can } from "@/lib/admin/gate";
import { createAdminClient } from "@/lib/supabase/admin";
import { authResponse, isSafeOrigin, readAuthBody } from "@/lib/auth/http";
import { seatsLeft } from "@/lib/events/seats";
import { newWaitlistInviteToken, WAITLIST_INVITE_TTL_MS } from "@/lib/events/waitlist";
import { sendCommunityEmail } from "@/lib/notifications/email";
import { waitlistSeatMessage } from "@/lib/events/waitlist-email";
import { enqueueWhatsAppNotification } from "@/lib/notifications/whatsapp-outbox";
import { CSC_WHATSAPP_FOOTER } from "@/lib/whatsapp/footer";
import { formatEventRange } from "@/lib/format";

const SITE = "https://csc.logicintelligencetechnologies.in";
const CONTACT_EMAIL = "coimbatorestartupcommunity@gmail.com";
const schema = z.object({ action: z.enum(["send_payment_link", "remove"]) });

/**
 * Waitlist actions for one person.
 * - send_payment_link: makes a new single-use payment link (valid 3 days) and sends it by email and WhatsApp.
 *   Sending again replaces the previous link.
 * - remove: takes the person off the waitlist and cancels any link they were sent.
 */
export async function POST(request: Request, { params }: { params: Promise<{ eventId: string; entryId: string }> }) {
  const ctx = await getAdminContext();
  if (ctx.mode !== "live" || !ctx.userId || !can(ctx, "registrations.approve")) {
    return authResponse({ error: "Permission denied." }, 403);
  }
  if (!isSafeOrigin(request)) return authResponse({ error: "Request origin could not be verified." }, 403);

  const { eventId, entryId } = await params;
  const ids = z.object({ eventId: z.string().uuid(), entryId: z.string().uuid() }).safeParse({ eventId, entryId });
  const body = schema.safeParse(await readAuthBody(request));
  if (!ids.success || !body.success) return authResponse({ error: "Invalid request." }, 422);

  const admin = createAdminClient() as unknown as SupabaseClient;
  const [{ data: entry, error: entryError }, { data: event, error: eventError }] = await Promise.all([
    admin.from("event_waitlist").select("id,event_id,full_name,email,whatsapp,status").eq("id", entryId).eq("event_id", eventId).maybeSingle(),
    admin.from("events").select("id,slug,title,status,starts_at,ends_at,venue,location,price_per_attendee,price_minor,admission,capacity").eq("id", eventId).maybeSingle(),
  ]);
  if (entryError || eventError) return authResponse({ error: "The waitlist could not be read. Please try again." }, 503);
  if (!entry || !event) return authResponse({ error: "Waitlist entry not found." }, 404);

  if (body.data.action === "remove") {
    const { error: removeError } = await admin.from("event_waitlist").update({ status: "cancelled", invite_token_hash: null, invite_expires_at: null, updated_at: new Date().toISOString() }).eq("id", entry.id);
    if (removeError) return authResponse({ error: "The person could not be removed from the waitlist. Please try again." }, 503);
    await admin.from("audit_logs").insert({ action: "event.waitlist_removed", actor_id: ctx.userId, actor_role: ctx.roles[0] ?? "admin", target_type: "event_waitlist", target_id: entry.id, before: { status: entry.status }, after: { status: "cancelled" } });
    revalidatePath(`/admin/events/${eventId}/registrations`);
    return authResponse({ ok: true });
  }

  if (event.status !== "published" || Date.parse(String(event.ends_at)) <= Date.now()) {
    return authResponse({ error: "This event is over or not published." }, 409);
  }
  if (entry.status === "cancelled") return authResponse({ error: "This person was removed from the waitlist." }, 409);
  // An offer without a free seat would end in an error for the person who gets it.
  const left = await seatsLeft(createAdminClient(), { id: eventId, capacity: event.capacity as number | null }).catch(() => undefined);
  if (left === undefined) return authResponse({ error: "The free seats could not be counted. Please try again." }, 503);
  if (left === 0) return authResponse({ error: "No seat is free. Raise the capacity of the event or cancel a registration first." }, 409);

  const { token, hash } = newWaitlistInviteToken();
  const expiresAt = new Date(Date.now() + WAITLIST_INVITE_TTL_MS);
  // Never let the link outlive the event itself.
  const endsAt = new Date(String(event.ends_at));
  const linkExpiry = expiresAt < endsAt ? expiresAt : endsAt;

  const { error } = await admin
    .from("event_waitlist")
    .update({ status: "invited", invite_token_hash: hash, invited_at: new Date().toISOString(), invite_expires_at: linkExpiry.toISOString(), invited_by: ctx.userId, updated_at: new Date().toISOString() })
    .eq("id", entry.id);
  if (error) return authResponse({ error: "Could not create the payment link." }, 500);

  const link = `${SITE}/events/${event.slug}?invite=${encodeURIComponent(token)}`;
  const priceMinor = typeof event.price_minor === "number" && event.price_minor > 0 ? event.price_minor : Math.round(Number(event.price_per_attendee ?? 0) * 100);
  const price = priceMinor > 0 ? `₹${(priceMinor / 100).toLocaleString("en-IN")}` : "";
  const when = formatEventRange(String(event.starts_at), String(event.ends_at));
  const where = [event.venue, event.location].filter((v) => typeof v === "string" && v).join(", ");
  const expiryText = new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "long", year: "numeric", hour: "numeric", minute: "2-digit" }).format(linkExpiry);
  const first = (String(entry.full_name).trim() || "there");

  const whatsappText = [
    "🎉 *Your seat is available!*",
    "",
    `Hello *${first}*, a seat is now available for *${event.title}* from the waitlist.`,
    "",
    `📅 ${when}`,
    where ? `📍 ${where}` : "",
    price ? `🎟️ Entry fee: ${price} per person` : "",
    "",
    price ? "👉 *Complete your registration and payment here:*" : "👉 *Complete your registration here:*",
    link,
    "",
    `Please sign in with *${entry.email}* when you register. This link is only for you and works until *${expiryText} IST*. Your QR entry pass will be emailed as soon as ${price ? "the payment is confirmed" : "you have registered"}.`,
    "",
    `Questions? Reply here or write to ${CONTACT_EMAIL}.`,
    "",
    CSC_WHATSAPP_FOOTER,
  ].filter((line, i, all) => !(line === "" && all[i - 1] === "")).join("\n");

  const sendWaitlistEmail = async () => {
    const message = waitlistSeatMessage({ eventTitle: String(event.title), name: first, email: String(entry.email), when, where, price, link, expires: expiryText });
    return sendCommunityEmail({ to: String(entry.email), ...message, notificationId: `waitlist-${entry.id}-${Date.now()}`, viaResend: true });
  };
  const [emailResult, whatsappResult] = await Promise.allSettled([
    sendWaitlistEmail(),
    enqueueWhatsAppNotification({ recipientPhone: String(entry.whatsapp), text: whatsappText, name: String(entry.full_name), messageType: "waitlist_payment_link", idempotencyKey: `waitlist-${entry.id}-${hash.slice(0, 12)}` }),
  ]);
  const emailSent = emailResult.status === "fulfilled";
  const whatsappQueued = whatsappResult.status === "fulfilled" && whatsappResult.value.success;

  await admin.from("audit_logs").insert({
    action: "event.waitlist_payment_link_sent",
    actor_id: ctx.userId,
    actor_role: ctx.roles[0] ?? "admin",
    target_type: "event_waitlist",
    target_id: entry.id,
    before: { status: entry.status },
    after: { status: "invited", expiresAt: linkExpiry.toISOString(), emailSent, whatsappQueued },
  });
  revalidatePath(`/admin/events/${eventId}/registrations`);

  if (!emailSent && !whatsappQueued) {
    return authResponse({ error: "The payment link was created but could not be sent by email or WhatsApp. Try again." }, 502);
  }
  return authResponse({ ok: true, emailSent, whatsappQueued, link, expiresAt: linkExpiry.toISOString() });
}
