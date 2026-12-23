import { greetingName } from "@/lib/greeting-name";
import { z } from "zod";
import { revalidatePath } from "next/cache";
import type { SupabaseClient } from "@supabase/supabase-js";
import { getAdminContext, can } from "@/lib/admin/gate";
import { createAdminClient } from "@/lib/supabase/admin";
import { authResponse, isSafeOrigin, readAuthBody } from "@/lib/auth/http";
import { newWaitlistInviteToken, WAITLIST_INVITE_TTL_MS } from "@/lib/events/waitlist";
import { sendCommunityEmail } from "@/lib/notifications/email";
import { escapeHtml } from "@/lib/notifications/email-components";
import { enqueueWhatsAppNotification } from "@/lib/notifications/whatsapp-outbox";
import { CSC_WHATSAPP_FOOTER } from "@/lib/services/community-pulse";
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
  const [{ data: entry }, { data: event }] = await Promise.all([
    admin.from("event_waitlist").select("id,event_id,full_name,email,whatsapp,status").eq("id", entryId).eq("event_id", eventId).maybeSingle(),
    admin.from("events").select("id,slug,title,status,starts_at,ends_at,venue,location,price_per_attendee,price_minor,admission").eq("id", eventId).maybeSingle(),
  ]);
  if (!entry || !event) return authResponse({ error: "Waitlist entry not found." }, 404);

  if (body.data.action === "remove") {
    await admin.from("event_waitlist").update({ status: "cancelled", invite_token_hash: null, invite_expires_at: null, updated_at: new Date().toISOString() }).eq("id", entry.id);
    await admin.from("audit_logs").insert({ action: "event.waitlist_removed", actor_id: ctx.userId, actor_role: ctx.roles[0] ?? "admin", target_type: "event_waitlist", target_id: entry.id, before: { status: entry.status }, after: { status: "cancelled" } });
    revalidatePath(`/admin/events/${eventId}/registrations`);
    return authResponse({ ok: true });
  }

  if (event.status !== "published" || Date.parse(String(event.starts_at)) <= Date.now()) {
    return authResponse({ error: "This event has already started or is not published." }, 409);
  }
  if (entry.status === "cancelled") return authResponse({ error: "This person was removed from the waitlist." }, 409);

  const { token, hash } = newWaitlistInviteToken();
  const expiresAt = new Date(Date.now() + WAITLIST_INVITE_TTL_MS);
  // Never let the link outlive the event itself.
  const startsAt = new Date(String(event.starts_at));
  const linkExpiry = expiresAt < startsAt ? expiresAt : startsAt;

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
  const first = greetingName(String(entry.full_name));

  const text = [
    `Hello ${first},`,
    "",
    `Good news! A seat is now available for ${event.title}, and you can confirm it from the waitlist.`,
    "",
    `Date and time: ${when}`,
    where ? `Venue: ${where}` : "",
    price ? `Entry fee: ${price} per person` : "",
    "",
    `Complete your registration and payment here: ${link}`,
    "",
    `Please sign in with this email address (${entry.email}) when you register. This link is only for you and works until ${expiryText} IST.`,
    "Your QR entry pass will be emailed to you as soon as the payment is confirmed.",
    "",
    `Questions? Reply to this email or write to ${CONTACT_EMAIL}.`,
    "",
    "Coimbatore Startup Community",
  ].filter((line, i, all) => !(line === "" && all[i - 1] === "")).join("\n");

  const html = `<!doctype html><html><body style="margin:0;background:#f6f5fb;font-family:Arial,Helvetica,sans-serif;color:#1d1b2f">
<div style="max-width:560px;margin:0 auto;padding:28px 20px">
<div style="background:#ffffff;border-radius:16px;padding:28px;border:1px solid #e6e3f2">
<p style="margin:0 0 6px;font-size:13px;font-weight:bold;letter-spacing:.04em;color:#6b5cff;text-transform:uppercase">Your seat is available</p>
<h1 style="margin:0 0 16px;font-size:22px;line-height:1.3">${escapeHtml(String(event.title))}</h1>
<p style="margin:0 0 16px;font-size:15px;line-height:1.6">Hello ${escapeHtml(first)},<br>Good news! A seat is now available for you from the waitlist. Please complete your registration and payment to confirm it.</p>
<table style="width:100%;border-collapse:collapse;font-size:14px;margin:0 0 20px">
<tr><td style="padding:6px 0;color:#6b6880;width:110px">Date and time</td><td style="padding:6px 0;font-weight:bold">${escapeHtml(when)}</td></tr>
${where ? `<tr><td style="padding:6px 0;color:#6b6880">Venue</td><td style="padding:6px 0;font-weight:bold">${escapeHtml(where)}</td></tr>` : ""}
${price ? `<tr><td style="padding:6px 0;color:#6b6880">Entry fee</td><td style="padding:6px 0;font-weight:bold">${escapeHtml(price)} per person</td></tr>` : ""}
</table>
<p style="margin:0 0 24px;text-align:center"><a href="${escapeHtml(link)}" style="display:inline-block;background:#1d1b2f;color:#ffffff;text-decoration:none;font-weight:bold;font-size:15px;padding:14px 26px;border-radius:10px">Complete registration and pay</a></p>
<p style="margin:0 0 10px;font-size:13px;line-height:1.6;color:#4a4760">Please sign in with this email address (<strong>${escapeHtml(String(entry.email))}</strong>) when you register. This link is only for you and works until <strong>${escapeHtml(expiryText)} IST</strong>.</p>
<p style="margin:0 0 10px;font-size:13px;line-height:1.6;color:#4a4760">Your QR entry pass will be emailed to you as soon as the payment is confirmed.</p>
<p style="margin:16px 0 0;font-size:12px;line-height:1.6;color:#8a879c">If the button does not work, copy this link into your browser:<br><span style="word-break:break-all">${escapeHtml(link)}</span></p>
</div>
<p style="margin:16px 0 0;text-align:center;font-size:12px;color:#8a879c">Coimbatore Startup Community · ${escapeHtml(CONTACT_EMAIL)}</p>
</div></body></html>`;

  const whatsappText = [
    "🎉 *Your seat is available!*",
    "",
    `Hello *${first}*, a seat is now available for *${event.title}* from the waitlist.`,
    "",
    `📅 ${when}`,
    where ? `📍 ${where}` : "",
    price ? `🎟️ Entry fee: ${price} per person` : "",
    "",
    "👉 *Complete your registration and payment here:*",
    link,
    "",
    `Please sign in with *${entry.email}* when you register. This link is only for you and works until *${expiryText} IST*. Your QR entry pass will be emailed as soon as the payment is confirmed.`,
    "",
    `Questions? Reply here or write to ${CONTACT_EMAIL}.`,
    "",
    CSC_WHATSAPP_FOOTER,
  ].filter((line, i, all) => !(line === "" && all[i - 1] === "")).join("\n");

  const [emailResult, whatsappResult] = await Promise.allSettled([
    sendCommunityEmail({ to: String(entry.email), subject: `Your seat is available: ${String(event.title).slice(0, 120)}`, text, html, notificationId: `waitlist-${entry.id}-${Date.now()}`, viaResend: true }),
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
