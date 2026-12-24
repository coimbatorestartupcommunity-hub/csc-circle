import { NextRequest, NextResponse } from "next/server";
import { isSafeOrigin } from "@/lib/auth/http";
import { readRegistrant } from "@/lib/events/registrant";
import { groupDetails } from "@/lib/finance/attendees";
import { isCashfreeConfigured } from "@/lib/payments/cashfree";
import { closeOrder, ensureCashfreeCheckout } from "@/lib/payments/cashfree-orders";
import { createPaymentOrder } from "@/lib/payments/orders";
import { bookingPauseReason } from "@/lib/services/system-settings";
import { createAdminClient } from "@/lib/supabase/admin";

const refuse = (error: string, status: number, extra: Record<string, unknown> = {}, headers: Record<string, string> = {}) =>
  NextResponse.json({ ok: false, error, ...extra }, { status, headers: { "Cache-Control": "no-store", ...headers } });

/** Opens the payment for a ticket. The browser continues on /pay/<reference>, which leads to Cashfree's payment page. */
export async function POST(request: NextRequest) {
  if (!isSafeOrigin(request)) return refuse("Invalid request origin.", 403);
  try {
    const paused = await bookingPauseReason("paid");
    if (paused) return refuse(paused, 503, { maintenance: true });

    const admin = createAdminClient();
    const checked = await readRegistrant(request, admin, "create-payment-order");
    if (!checked.ok) return refuse(checked.error, checked.status, {}, checked.retryAfter ? { "Retry-After": String(checked.retryAfter) } : {});
    if (!isCashfreeConfigured()) return refuse("Online payment is not available right now. Please try again in a few minutes.", 503);

    const { userId, data, invited } = checked.registrant;
    const group = groupDetails(data.additionalAttendees ?? [], data.notes);
    const result = await createPaymentOrder(admin, {
      eventId: data.eventId,
      fullName: data.fullName,
      email: data.email,
      whatsapp: data.whatsapp,
      organization: data.organization,
      role: data.role,
      attendeeCount: data.attendeeCount,
      additionalAttendeeNames: group.names,
      dietaryAccessibilityNotes: group.notes,
      referralSource: data.referralSource || undefined,
      consentContact: data.consentContact,
      consentPaymentTerms: data.consentTerms,
      userId,
      waitlistInviteEventId: invited ? data.eventId : undefined,
    });
    if (!result.ok) return refuse(result.error, result.status);

    // Opens the same order at Cashfree. A resumed order keeps the one it already has.
    try {
      await ensureCashfreeCheckout(admin, result.order);
    } catch (error) {
      console.error("[cashfree] order creation failed:", error instanceof Error ? error.message : error);
      await closeOrder(admin, result.order);
      return refuse("The payment page could not be opened. You have not been charged. Please try again.", 502);
    }
    return NextResponse.json({ ok: true, order: { orderReference: result.order.order_reference } }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("[payments] order failed:", error instanceof Error ? error.message : error);
    return refuse("We could not start the payment. You have not been charged. Please try again.", 500);
  }
}
