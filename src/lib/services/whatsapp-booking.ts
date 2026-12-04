import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { createPaymentOrder } from "@/lib/payments/orders";
import { attachRazorpayPaymentLink } from "@/lib/payments/razorpay-orders";
import { formatINR, isRazorpayConfigured } from "@/lib/payments/razorpay";
import { CSC_WHATSAPP_FOOTER } from "@/lib/services/community-pulse";

const SITE = process.env.APP_BASE_URL || process.env.NEXT_PUBLIC_SITE_URL || "https://csc.logicintelligencetechnologies.in";

/**
 * WhatsApp-native booking (live path: /api/webhooks/msg91 -> whatsapp-inbound-router).
 *   BOOK            -> numbered list of upcoming events
 *   BOOK 2          -> summary + price + terms; asks the member to confirm
 *   BOOK 2 CONFIRM  -> creates a Razorpay-gated order and replies with a payment link
 *
 * The explicit CONFIRM reply is the member's acceptance of the payment terms.
 * Nothing is marked paid here: Razorpay's webhook / the verify route settle the
 * order through the audited fulfilment RPC, which issues the registration.
 * Only existing members (membership claim matched by WhatsApp number) can book
 * this way; everyone else is sent to the email-verified website checkout.
 */
export async function handleWhatsAppBooking(phone: string, cmd: string): Promise<string> {
  const admin = createAdminClient();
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
      `By continuing you accept the event registration & payment terms: ${SITE}/terms\n\n` +
      `Reply *BOOK ${index} CONFIRM* and I'll send your secure Razorpay payment link (valid 24 hours).\n\n${CSC_WHATSAPP_FOOTER}`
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
  if (!claim?.full_name || !claim.linked_account_email) {
    return `I couldn't find a CSC membership linked to this WhatsApp number. Please book on the website (email-verified): ${eventUrl}`;
  }

  const created = await createPaymentOrder(admin, {
    eventId: event.id,
    fullName: claim.full_name,
    email: claim.linked_account_email,
    whatsapp: `+91${tenDigit}`,
    organization: "CSC Member",
    role: "Other",
    attendeeCount: 1,
    referralSource: "WhatsApp",
    consentContact: true,
    consentPaymentTerms: true,
    userId: claim.user_id ?? undefined,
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
      `✅ *Your booking is ready — ${event.title}*\n\n` +
      `💳 Pay ${formatINR(Number(created.order.amount_paise))} securely (UPI / card / netbanking):\n${link.short_url}\n\n` +
      `🧾 Reference: ${created.order.order_reference}\n⏳ Link valid for 24 hours.\n\n` +
      `Once paid, your entry pass is issued automatically. Reply *PASS* to fetch it.\n\n${CSC_WHATSAPP_FOOTER}`
    );
  } catch (err) {
    console.error("[whatsapp-booking] payment link failed:", err instanceof Error ? err.message : err);
    return `Sorry, I couldn't create your payment link just now. Please try again shortly or book here: ${eventUrl}`;
  }
}
