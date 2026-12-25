import "server-only";
import { LISTED_EVENTS } from "@/lib/events/listed";
import { isWhatsAppUserId } from "@/lib/whatsapp/meta-webhook";
import { createAdminClient } from "@/lib/supabase/admin";
import { read } from "@/lib/supabase/read";
import { seatsLeft } from "@/lib/events/seats";
import { phoneKey } from "@/lib/phone/key";
import { createPaymentOrder } from "@/lib/payments/orders";
import { ensureCashfreeCheckout } from "@/lib/payments/cashfree-orders";
import { formatINR, isCashfreeConfigured } from "@/lib/payments/cashfree";
import { CSC_WHATSAPP_FOOTER } from "@/lib/whatsapp/footer";
import { FEATURED_EVENT, featuredEventInvite, isFeaturedEventActive, type AgentLanguage } from "@/lib/services/featured-event";
import { bookingPauseReason } from "@/lib/services/system-settings";
import { mentionsFeaturedEvent, parseGuestDetails } from "@/lib/services/whatsapp-booking-intent";

const SITE = process.env.APP_BASE_URL || process.env.NEXT_PUBLIC_SITE_URL || "https://csc.logicintelligencetechnologies.in";

export type WhatsAppMember = { userId: string; fullName: string; email: string };

/**
 * The CSC member who owns a WhatsApp number. WhatsApp has already proved that the person writing owns it. The account on
 * which the number was confirmed comes first, then the oldest account that lists it. The whole number is compared, with
 * its country code, and the email address is always the account's own sign-in address. Throws when the lookup fails.
 */
export async function findMemberByWhatsApp(
  admin: ReturnType<typeof createAdminClient>,
  phone: string,
): Promise<WhatsAppMember | null> {
  if (isWhatsAppUserId(phone)) return null;
  const accounts = await read(admin.rpc("csc_accounts_for_phone", { p_phone: phone }));
  const account = (accounts ?? []).find((row) => !row.phone_only && row.full_name?.trim());
  return account ? { userId: account.account_id, fullName: account.full_name!.trim(), email: account.email } : null;
}

/**
 * WhatsApp-native booking (live path: /api/webhooks/whatsapp -> whatsapp-inbound-router).
 *   BOOK            -> numbered list of upcoming events
 *   BOOK 2          -> summary + price + terms; asks the member to confirm
 *   BOOK 2 CONFIRM  -> creates a Cashfree-gated order and replies with a payment link
 *
 *   BOOK 2 CONFIRM <name>, <email> -> same, for people who are not CSC members yet (guest checkout)
 *
 * It is also reached from natural language ("I want to register for the women's event"): see
 * whatsapp-booking-intent.ts. The reply language is English or Tanglish.
 *
 * The explicit CONFIRM reply is the attendee's acceptance of the payment terms.
 * Nothing is marked paid here: Cashfree's webhook / the return page settle the
 * order through the audited fulfilment RPC, which issues the registration.
 * Members (membership claim matched by WhatsApp number) are booked with their saved name and email;
 * guests give their name and email in the CONFIRM message, and the entry pass and receipt are emailed there.
 */
export async function handleWhatsAppBooking(
  phone: string,
  cmd: string,
  opts: { lang?: AgentLanguage; naturalText?: string } = {}
): Promise<string> {
  const admin = createAdminClient();
  const ta = opts.lang === "tanglish";
  const args = cmd.replace(/^(book|register)\s*/i, "").trim().split(/\s+/).filter(Boolean);

  const { data: published, error: eventsError } = await admin
    .from("events")
    .select("id, title, slug, starts_at, venue, location, admission, price_minor, capacity, registration_state, registration_deadline")
    .eq("status", "published")
    .or(LISTED_EVENTS)
    .gte("starts_at", new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString())
    .order("starts_at", { ascending: true })
    .limit(10);

  if (eventsError) {
    return ta
      ? `⚠️ *Event list-a ippo load panna mudiyala.* Konjam neram kazhichu try pannunga, illa inga paarunga: ${SITE}/events`
      : `⚠️ *We could not load the event list just now.* Please try again shortly, or see ${SITE}/events`;
  }

  // Only events that still accept registrations: a closed or full event would fail at the payment step.
  const open = (published ?? []).filter(
    (e) => (e.registration_state ?? "open") === "open" && (!e.registration_deadline || Date.parse(e.registration_deadline) > Date.now()),
  );
  // When the seats cannot be counted the event stays in the list, and the booking itself checks them again.
  const free = await Promise.all(open.map((e) => seatsLeft(admin, e).catch(() => null)));
  const events = open.filter((_, index) => free[index] !== 0);

  if (events.length === 0) {
    const closed = (published ?? []).length > 0;
    return [
      ta ? "🎟️ *Ippo booking-ku endha event-um open-a illa*" : "🎟️ *No event is open for booking right now*",
      "",
      closed
        ? ta ? "Adutha event-oda registration ippo close aagi irukku. Details inga:" : "Registration for the next event is closed at the moment. See the details here:"
        : ta ? "Pudhu events inga announce aagum:" : "New events are announced here:",
      `${SITE}/events`,
      "",
      CSC_WHATSAPP_FOOTER,
    ].join("\n");
  }

  const fmtDate = (iso: string) =>
    new Date(iso).toLocaleDateString("en-IN", {
      day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Kolkata",
    });
  const price = (e: { price_minor: number | null }) => (e.price_minor ? `₹${e.price_minor / 100}` : "Free");

  // Natural-language request: jump straight to the featured event when the person means it (or it is the only one).
  if (args.length === 0 && opts.naturalText) {
    const featuredIndex = events.findIndex((e) => e.slug === FEATURED_EVENT.slug);
    if (featuredIndex >= 0 && isFeaturedEventActive() && (mentionsFeaturedEvent(opts.naturalText) || events.length === 1)) {
      args.push(String(featuredIndex + 1));
    } else if (events.length === 1) {
      args.push("1");
    }
  }

  if (args.length === 0) {
    const invite = featuredEventInvite(opts.lang ?? "en");
    return (
      `🎟️ *Book an Event Ticket*\n\n` +
      (invite.length ? `${invite.join("\n")}\n` : "") +
      `Upcoming events:\n\n` +
      events.map((e, i) => `${i + 1}. *${e.title}*\n   📅 ${fmtDate(e.starts_at)} IST\n   💰 ${price(e)}`).join("\n\n") +
      `\n\n${ta ? "Event-oda number-oda reply pannunga, udhaaranam:" : "Reply with the event number, for example:"} *BOOK 1*\n\n${CSC_WHATSAPP_FOOTER}`
    );
  }

  const index = Number.parseInt(args[0], 10);
  const event = Number.isInteger(index) ? events[index - 1] : undefined;
  if (!event) return `Please choose a number from the list, for example *BOOK 1*. Send */book* to see the list again.`;

  const eventUrl = `${SITE}/events/${event.slug}`;
  if (event.admission !== "paid" || !event.price_minor) {
    return `✅ *${event.title}* is free to join. Register here: ${eventUrl}\n\n${CSC_WHATSAPP_FOOTER}`;
  }

  if ((args[1] || "").toUpperCase() !== "CONFIRM") {
    return (
      `🎟️ *${event.title}*\n\n` +
      `📅 ${fmtDate(event.starts_at)} IST\n📍 ${event.venue || event.location || "Coimbatore"}\n💰 *${price(event)}* ${ta ? "oru nabarukku" : "per person"}\n\n` +
      (ta
        ? `*Ungal seat-a reserve panna*\n` +
          `• *CSC member*: *BOOK ${index} CONFIRM* nu reply pannunga. Ungal membership details-a use panni, secure payment link-a udane anuppuvom.\n` +
          `• *Member illana*: ungal peyar + email-oda reply pannunga:\n  *BOOK ${index} CONFIRM Priya Sharma, priya@example.com*\n\n` +
          `Payment link 24 mani neram varai valid. Payment mudinjadum, ungal entry pass & receipt andha email address-ku anuppapadum.\n\n` +
          `CONFIRM nu reply pannuvadhan moolam, event registration & payment terms-a accept panreenga: ${SITE}/terms\n\n`
        : `*To reserve your seat*\n` +
          `• *CSC member*: reply *BOOK ${index} CONFIRM*. We will use your membership details and send your secure payment link right away.\n` +
          `• *Not a member yet*: reply with your name and email:\n  *BOOK ${index} CONFIRM Priya Sharma, priya@example.com*\n\n` +
          `Your payment link stays valid for up to 24 hours. Once payment is complete, your entry pass and receipt are delivered to your registered email address.\n\n` +
          `By replying CONFIRM, you accept the event registration and payment terms: ${SITE}/terms\n\n`) +
      `${CSC_WHATSAPP_FOOTER}`
    );
  }

  const paused = await bookingPauseReason("paid");
  if (paused) return `⏸️ *${ta ? "Booking ippo pause aagi irukku" : "Booking is paused right now"}*\n\n${paused}\n\n${ta ? "Event details inga" : "Event details"}: ${eventUrl}\n\n${CSC_WHATSAPP_FOOTER}`;

  if (!isCashfreeConfigured()) {
    return `Booking over WhatsApp isn't available right now. Please book here: ${eventUrl}`;
  }

  // A booking needs a phone number, and WhatsApp hides it for people who use a username.
  if (isWhatsAppUserId(phone)) {
    return ta
      ? `Ungal WhatsApp number hide aagi irukku, athanala inga book panna mudiyala. Website-la book pannunga: ${eventUrl}`
      : `WhatsApp hides your phone number, so we cannot book your seat here. Please book on the website: ${eventUrl}`;
  }

  const member = await findMemberByWhatsApp(admin, phone).catch((error: unknown) => {
    console.error("[whatsapp-booking] member lookup failed:", error instanceof Error ? error.message : error);
    return "unreadable" as const;
  });
  if (member === "unreadable") {
    return ta
      ? `⚠️ *Ungal booking-a ippo mudikka mudiyala.* Oru nimisham kazhichu marupadiyum anuppunga, illa inga book pannunga: ${eventUrl}`
      : `⚠️ *We could not complete your booking just now.* Please send it again in a minute, or book here: ${eventUrl}`;
  }
  const guest = member ? null : parseGuestDetails(args.slice(2).join(" "));
  if (!member && !guest) {
    return ta
      ? `Ungal WhatsApp number-a CSC membership-oda match panna mudiyala, athanala sila details venum.\n\n` +
        `Ungal peyar + email-oda reply pannunga:\n*BOOK ${index} CONFIRM Priya Sharma, priya@example.com*\n\n` +
        `Entry pass & receipt andha email-ku anuppuvom. Website-la book panna: ${eventUrl}\n\n` +
        `CSC member-a irundha, */support* nu reply pannunga, ungal number-a membership-oda link panni tharuvom.\n\n${CSC_WHATSAPP_FOOTER}`
      : `We couldn't match this WhatsApp number to a CSC membership, so we need a few details to reserve your seat.\n\n` +
        `Please reply with your name and email:\n*BOOK ${index} CONFIRM Priya Sharma, priya@example.com*\n\n` +
        `Your entry pass and receipt will be sent to that email address. Prefer the website? Book here: ${eventUrl}\n\n` +
        `Already a CSC member? Reply */support* and our team will link this number to your membership.\n\n${CSC_WHATSAPP_FOOTER}`;
  }

  const created = await createPaymentOrder(admin, {
    eventId: event.id,
    fullName: member ? member.fullName : (guest as { name: string }).name,
    email: member ? member.email : (guest as { email: string }).email,
    whatsapp: `+${phoneKey(phone)}`,
    organization: member ? "CSC Member" : "Guest",
    role: "Other",
    attendeeCount: 1,
    referralSource: "WhatsApp",
    consentContact: true,
    consentPaymentTerms: true,
    userId: member?.userId,
    whatsappVerified: true,
    linkValidForMinutes: 24 * 60,
  });
  if (!created.ok) {
    return `Sorry, this booking can't be created: ${created.error}`;
  }

  try {
    // The person pays on our own branded page (/pay/<reference>), which then opens the secure Cashfree payment page.
    await ensureCashfreeCheckout(admin, created.order);
    const payUrl = `${SITE}/pay/${created.order.order_reference}`;
    return (
      `✅ *${ta ? "Ungal booking ready" : "Your booking is ready"}: ${event.title}*\n\n` +
      `💰 ${ta ? "Thogai" : "Amount"}: *${formatINR(Number(created.order.amount_paise))}*\n` +
      `💳 ${ta ? "Secure-a pay panna (UPI / card / netbanking)" : "Pay securely (UPI / card / netbanking)"}:\n${payUrl}\n\n` +
      `🧾 Reference: ${created.order.order_reference}\n⏳ ${ta ? `Indha link ${fmtDate(created.order.expires_at)} varai valid.` : `This link is valid until ${fmtDate(created.order.expires_at)}.`}\n\n` +
      (ta
        ? `Payment mudinjadum, ungal entry pass thaanaave issue aagum${member ? ". *PASS* nu reply panni, inge WhatsApp-layum edukkalam" : ", receipt-oda email-ku varum"}.`
        : `Your seat is confirmed once the payment is complete. Your entry pass is issued automatically${member ? ". Reply *PASS* to receive it here on WhatsApp as well" : " and emailed to you with your receipt"}.`) +
      `\n\n${CSC_WHATSAPP_FOOTER}`
    );
  } catch (err) {
    console.error("[whatsapp-booking] payment link failed:", err instanceof Error ? err.message : err);
    return `Sorry, I couldn't create your payment link just now. Please try again shortly or book here: ${eventUrl}`;
  }
}
