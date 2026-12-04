import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { createPaymentOrder } from "@/lib/payments/orders";
import { attachRazorpayPaymentLink } from "@/lib/payments/razorpay-orders";
import { formatINR, isRazorpayConfigured } from "@/lib/payments/razorpay";
import { CSC_WHATSAPP_FOOTER } from "@/lib/services/community-pulse";
import { FEATURED_EVENT, isFeaturedEventActive, type AgentLanguage } from "@/lib/services/featured-event";
import { mentionsFeaturedEvent, parseGuestDetails } from "@/lib/services/whatsapp-booking-intent";

const SITE = process.env.APP_BASE_URL || process.env.NEXT_PUBLIC_SITE_URL || "https://csc.logicintelligencetechnologies.in";

/**
 * WhatsApp-native booking (live path: /api/webhooks/msg91 -> whatsapp-inbound-router).
 *   BOOK            -> numbered list of upcoming events
 *   BOOK 2          -> summary + price + terms; asks the member to confirm
 *   BOOK 2 CONFIRM  -> creates a Razorpay-gated order and replies with a payment link
 *
 *   BOOK 2 CONFIRM <name>, <email> -> same, for people who are not CSC members yet (guest checkout)
 *
 * It is also reached from natural language ("I want to register for the women's event"): see
 * whatsapp-booking-intent.ts. The reply language is English or Tanglish.
 *
 * The explicit CONFIRM reply is the attendee's acceptance of the payment terms.
 * Nothing is marked paid here: Razorpay's webhook / the verify route settle the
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

  const { data: events } = await admin
    .from("events")
    .select("id, title, slug, starts_at, venue, location, admission, price_minor")
    .eq("status", "published")
    .gte("starts_at", new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString())
    .order("starts_at", { ascending: true })
    .limit(10);

  if (!events || events.length === 0) {
    return `📅 No events are open for booking right now. Browse ${SITE}/events\n\n${CSC_WHATSAPP_FOOTER}`;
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
    return (
      `🎟️ *Book an event*\n\n` +
      events.map((e, i) => `${i + 1}. *${e.title}*\n   📅 ${fmtDate(e.starts_at)} IST\n   💰 ${price(e)}`).join("\n\n") +
      `\n\nReply *BOOK <number>* (e.g. BOOK 1) to continue.\n\n${CSC_WHATSAPP_FOOTER}`
    );
  }

  const index = Number.parseInt(args[0], 10);
  const event = Number.isInteger(index) ? events[index - 1] : undefined;
  if (!event) return `Please reply *BOOK <number>* using a number from the list. Send *BOOK* to see it again.`;

  const eventUrl = `${SITE}/events/${event.slug}`;
  if (event.admission !== "paid" || !event.price_minor) {
    return `✅ *${event.title}* is free to join. Register here: ${eventUrl}\n\n${CSC_WHATSAPP_FOOTER}`;
  }

  if ((args[1] || "").toUpperCase() !== "CONFIRM") {
    return (
      `🎟️ *${event.title}*\n📅 ${fmtDate(event.starts_at)} IST\n📍 ${event.venue || event.location || "Coimbatore"}\n💰 *${price(event)}* per person\n\n` +
      `${ta ? "Continue pannina, event registration & payment terms-a accept panreenga:" : "By continuing you accept the event registration & payment terms:"} ${SITE}/terms\n\n` +
      (ta
        ? `CSC member-a irundha *BOOK ${index} CONFIRM* nu reply pannunga, secure Razorpay payment link anupuren (24 mani neram valid).\n` +
          `Member illana, ungal peyar + email-oda reply pannunga:\n*BOOK ${index} CONFIRM Priya Sharma, priya@example.com*\n`
        : `If you are a CSC member, reply *BOOK ${index} CONFIRM* and I'll send your secure Razorpay payment link (valid 24 hours).\n` +
          `If not, reply with your name and email:\n*BOOK ${index} CONFIRM Priya Sharma, priya@example.com*\n`) +
      `${ta ? "Entry pass & receipt andha email-ku varum." : "Your entry pass and receipt are emailed to that address."}\n\n${CSC_WHATSAPP_FOOTER}`
    );
  }

  if (!isRazorpayConfigured()) {
    return `Booking over WhatsApp isn't available right now. Please book here: ${eventUrl}`;
  }

  const tenDigit = phone.replace(/\D/g, "").slice(-10);
  const { data: claims } = await admin
    .from("membership_claims")
    .select("user_id, full_name, linked_account_email")
    .ilike("whatsapp", `%${tenDigit}%`)
    .order("submitted_at", { ascending: false })
    .limit(1);
  const claim = claims?.[0];
  const member = claim?.full_name && claim.linked_account_email ? claim : null;
  const guest = member ? null : parseGuestDetails(args.slice(2).join(" "));
  if (!member && !guest) {
    return ta
      ? `Ungal number-oda CSC membership kedaikala. Guest-a book panna, ungal peyar + email-oda reply pannunga:\n*BOOK ${index} CONFIRM Priya Sharma, priya@example.com*\nAllathu website-la book pannalam: ${eventUrl}`
      : `I couldn't find a CSC membership linked to this WhatsApp number. To book as a guest, reply with your name and email:\n*BOOK ${index} CONFIRM Priya Sharma, priya@example.com*\nOr book on the website: ${eventUrl}`;
  }

  const created = await createPaymentOrder(admin, {
    eventId: event.id,
    fullName: member ? (member.full_name as string) : (guest as { name: string }).name,
    email: member ? (member.linked_account_email as string) : (guest as { email: string }).email,
    whatsapp: `+91${tenDigit}`,
    organization: member ? "CSC Member" : "Guest",
    role: "Other",
    attendeeCount: 1,
    referralSource: "WhatsApp",
    consentContact: true,
    consentPaymentTerms: true,
    userId: member?.user_id ?? undefined,
    gateway: "razorpay",
    expiresInMinutes: 24 * 60,
  });
  if (!created.ok) {
    return `Sorry, this booking can't be created: ${created.error}`;
  }

  try {
    const link = await attachRazorpayPaymentLink(admin, created.order, {
      description: `${event.title} — CSC Circle`,
      callbackUrl: eventUrl,
    });
    return (
      `✅ *${ta ? "Ungal booking ready" : "Your booking is ready"} — ${event.title}*\n\n` +
      `💳 ${ta ? "Securea pay pannunga" : "Pay"} ${formatINR(Number(created.order.amount_paise))} ${ta ? "(UPI / card / netbanking)" : "securely (UPI / card / netbanking)"}:\n${link.short_url}\n\n` +
      `🧾 Reference: ${created.order.order_reference}\n⏳ ${ta ? "Link 24 mani neram valid." : "Link valid for 24 hours."}\n\n` +
      (ta
        ? `Pay pannina udane entry pass thaanaave issue aagum${member ? ". *PASS* nu reply panni edukkalam" : ", email-ku varum"}.`
        : `Once paid, your entry pass is issued automatically${member ? ". Reply *PASS* to fetch it" : " and emailed to you"}.`) +
      `\n\n${CSC_WHATSAPP_FOOTER}`
    );
  } catch (err) {
    console.error("[whatsapp-booking] payment link failed:", err instanceof Error ? err.message : err);
    return `Sorry, I couldn't create your payment link just now. Please try again shortly or book here: ${eventUrl}`;
  }
}
