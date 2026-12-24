import { randomBytes } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { noSeatsMessage, seatsHeldByCheckouts, seatsLeft } from "@/lib/events/seats";
import { phoneKey } from "@/lib/phone/key";
import type { Database } from "@/lib/supabase/database.types";
import { closeOrder, settleCashfreePayment, type OrderRow } from "./cashfree-orders";
import { areEventPaymentsClosed, PAYMENTS_CLOSED_MESSAGE } from "./event-closed";

export interface CreateOrderParams {
  eventId: string;
  fullName: string;
  email: string;
  whatsapp: string;
  organization: string;
  role: Database["public"]["Enums"]["paid_registration_role"];
  attendeeCount: number;
  additionalAttendeeNames?: string;
  referralSource?: Database["public"]["Enums"]["paid_registration_referral"];
  dietaryAccessibilityNotes?: string;
  consentContact?: boolean;
  consentPaymentTerms?: boolean;
  /** The signed-in account. Bookings on WhatsApp can also come from people without one. */
  userId?: string;
  /**
   * Set only by the order route after it has verified a waitlist payment link for this event and email.
   * It lets that one invited person book after registration has closed.
   */
  waitlistInviteEventId?: string;
  /** WhatsApp has proved that the number belongs to the person who is booking, so an open order with this number is theirs. */
  whatsappVerified?: boolean;
  /** How long a payment link may be used, for links that are sent out (WhatsApp). A normal checkout has 30 minutes. */
  linkValidForMinutes?: number;
}

export function generateOrderReference(): string {
  const hex = randomBytes(6).toString("hex").toUpperCase();
  return `CSC-ORD-${hex}`;
}

/** The names on the tickets: the person who books, then one per line for everybody else. */
export function parseAttendeeList(
  fullName: string,
  attendeeCount: number,
  additionalNamesRaw?: string | null
): string[] {
  const result: string[] = [fullName.trim()];
  if (attendeeCount > 1 && additionalNamesRaw) {
    const extras = additionalNamesRaw
      .split(/[\r\n;]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    for (const name of extras) {
      if (result.length < attendeeCount) {
        result.push(name);
      }
    }
  }
  return result;
}

type CreateOrderResult =
  | { ok: true; order: OrderRow }
  | { ok: false; error: string; status: number };

const refuse = (error: string, status: number): CreateOrderResult => ({ ok: false, error, status });
const ORDER_IN_PROGRESS =
  "A booking with this email address is already open. Please finish that payment, or wait 30 minutes and try again.";
const TICKET_ON_ITS_WAY = "We have already received your payment for this event. Your ticket is on its way to your email, so please do not pay again.";

/** When a payment link stops working: never after the event is over or registration has closed, and never before a checkout can be finished. */
function linkExpiry(minutes: number, event: { ends_at: string; registration_deadline: string | null }, now: number): string {
  const ends = [now + minutes * 60_000, Date.parse(event.ends_at)];
  if (event.registration_deadline) ends.push(Date.parse(event.registration_deadline));
  return new Date(Math.max(Math.min(...ends), now + 30 * 60_000)).toISOString();
}

/** Checks the event, the seats and the names, and opens an order for a ticket. The price always comes from the event. */
export async function createPaymentOrder(admin: SupabaseClient<Database>, params: CreateOrderParams): Promise<CreateOrderResult> {
  const {
    eventId,
    fullName,
    email,
    whatsapp,
    organization,
    role,
    attendeeCount,
    additionalAttendeeNames,
    referralSource,
    dietaryAccessibilityNotes,
    consentContact = false,
    consentPaymentTerms = false,
    userId,
  } = params;

  if (!consentPaymentTerms) return refuse("You must affirmatively accept the event registration and payment terms.", 422);

  // Every ticket carries a name, so every name must be given, and only once.
  const attendees = parseAttendeeList(fullName, attendeeCount, additionalAttendeeNames);
  if (attendees.length !== attendeeCount) {
    return refuse(`Please provide all ${attendeeCount} attendee names. Currently provided: ${attendees.length}.`, 422);
  }
  if (new Set(attendees.map((name) => name.toLocaleLowerCase("en-IN"))).size !== attendees.length) {
    return refuse("Each attendee must have a distinct name.", 422);
  }

  // 1. The event
  const { data: event, error: eventError } = await admin
    .from("events")
    .select("id,title,status,registration_state,ends_at,registration_deadline,admission,price_per_attendee,price_minor,max_attendees_per_registration,capacity")
    .eq("id", eventId)
    .maybeSingle();
  if (eventError || !event) return refuse("Event not found.", 404);

  const now = Date.now();
  // A verified waitlist payment link bypasses the closed registration window, but never a completed or past event.
  const invitedFromWaitlist =
    params.waitlistInviteEventId === event.id && ["open", "closed", "full"].includes(String(event.registration_state));
  if (
    event.status !== "published" ||
    event.admission !== "paid" ||
    (!invitedFromWaitlist && event.registration_state !== "open") ||
    Date.parse(event.ends_at) <= now ||
    (!invitedFromWaitlist && event.registration_deadline && Date.parse(event.registration_deadline) <= now)
  ) {
    return refuse("Registration is not open for this event.", 409);
  }

  const paymentsClosed = await areEventPaymentsClosed(admin, event.id).catch(() => null);
  if (paymentsClosed === null) return refuse("We could not start the payment just now. Please try again in a minute.", 503);
  if (paymentsClosed) return refuse(PAYMENTS_CLOSED_MESSAGE, 409);

  const limit = event.max_attendees_per_registration ?? 10;
  if (attendeeCount > limit) return refuse(`One person can book up to ${limit} ${limit === 1 ? "seat" : "seats"} for this event.`, 422);

  const pricePaise = event.price_minor > 0 ? event.price_minor : Math.round(Number(event.price_per_attendee ?? 0) * 100);
  if (!(pricePaise > 0)) return refuse("Event ticket price is invalid.", 422);
  const amountPaise = pricePaise * attendeeCount;

  // 2. The seats. Whoever is paying at this moment keeps theirs, so nobody pays for a seat that is gone.
  const lowerEmail = email.toLowerCase().trim();
  try {
    const left = await seatsLeft(admin, event);
    if (left !== null) {
      if (attendeeCount > left) return refuse(noSeatsMessage(left), 409);
      const held = await seatsHeldByCheckouts(admin, event.id, lowerEmail);
      if (attendeeCount > left - held) return refuse("The last seats are being booked by someone else right now. Please try again in 15 minutes.", 409);
    }
  } catch (error) {
    console.error("[payments]", error instanceof Error ? error.message : error);
    return refuse("We could not start the payment just now. Please try again in a minute.", 503);
  }

  // 3. What this person already has for the event
  const [orders, bookings, passes] = await Promise.all([
    admin.from("event_payment_orders").select("*").eq("event_id", event.id).eq("email", lowerEmail).in("status", ["pending", "processing", "needs_review"]).limit(5),
    admin.from("paid_event_registrations").select("id").eq("event_id", event.id).eq("email", lowerEmail).not("status", "in", "(rejected,cancelled)").limit(1),
    admin.from("event_registrations").select("id").eq("event_id", event.id).eq("source_email", lowerEmail).not("status", "in", "(cancelled,refunded)").limit(1),
  ]);
  // Without an answer nobody is charged: it could be the second payment for the same seat.
  if (orders.error || bookings.error || passes.error) {
    console.error("[payments] earlier bookings could not be read:", (orders.error ?? bookings.error ?? passes.error)?.message);
    return refuse("We could not start the payment just now. Please try again in a minute.", 503);
  }
  if (bookings.data.length || passes.data.length) return refuse("You are already registered for this event. Your entry pass is in your profile and in your confirmation email.", 409);
  if (orders.data.some((order) => order.status === "needs_review")) {
    return refuse("We have received your payment for this event and are checking it. Please do not pay again. We will write to you by email.", 409);
  }

  const active = orders.data[0];
  if (active) {
    const isExpired = Date.parse(active.expires_at) <= now;
    const isOwner =
      Boolean(userId && active.user_id === userId) ||
      Boolean(params.whatsappVerified && phoneKey(active.whatsapp) === phoneKey(whatsapp));
    // Nobody can take over or read somebody else's order.
    if (!isExpired && !isOwner) return refuse(ORDER_IN_PROGRESS, 409);
    if (!isExpired && active.amount_paise === amountPaise && active.attendee_count === attendeeCount) {
      return { ok: true, order: active };
    }
    // The order has run out, or the number of seats changed: a new order replaces it, unless it was paid in the meantime.
    if ((await closeOrder(admin, active, isExpired ? "expired" : "cancelled")).paid) {
      await settleCashfreePayment(admin, active, "recheck");
      return refuse(TICKET_ON_ITS_WAY, 409);
    }
  }

  // 4. The new order
  const { data: order, error: insertError } = await admin
    .from("event_payment_orders")
    .insert({
      order_reference: generateOrderReference(),
      event_id: event.id,
      user_id: userId || null,
      full_name: fullName.trim(),
      email: lowerEmail,
      whatsapp: whatsapp.trim(),
      organization: organization.trim(),
      role,
      attendee_count: attendeeCount,
      additional_attendee_names: additionalAttendeeNames?.trim() || null,
      referral_source: referralSource || null,
      dietary_accessibility_notes: dietaryAccessibilityNotes?.trim() || null,
      amount_paise: amountPaise,
      currency: "INR",
      status: "pending",
      payment_gateway: "cashfree",
      consent_contact: consentContact,
      consent_payment_terms: consentPaymentTerms,
      ...(params.linkValidForMinutes ? { expires_at: linkExpiry(params.linkValidForMinutes, event, now) } : {}),
    })
    .select("*")
    .single();
  if (insertError || !order) {
    // The same person pressed the button twice: one open order per person and event.
    if (insertError?.code === "23505") return refuse(ORDER_IN_PROGRESS, 409);
    console.error("[payments] order not created:", insertError?.message);
    return refuse("Failed to initialize payment order.", 500);
  }

  await admin.from("event_payment_events").insert({
    order_id: order.id,
    event_type: "order.created",
    details: { orderReference: order.order_reference, amountPaise },
  });
  return { ok: true, order };
}
