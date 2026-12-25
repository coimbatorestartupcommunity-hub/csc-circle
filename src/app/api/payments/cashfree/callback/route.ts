import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { clientIp, distributedRateLimit } from "@/lib/rate-limit";
import { findOrderForPayment, settleCashfreePayment } from "@/lib/payments/cashfree-orders";

const REFERENCE = /^CSC-ORD-[0-9A-Z]{8,32}$/;

/** Always send the customer back to our own page, whatever happened. */
function back(request: NextRequest, reference: string | null, status: string) {
  const path = reference && REFERENCE.test(reference) ? `/pay/${reference}?status=${status}` : "/events";
  return NextResponse.redirect(new URL(path, request.url), { status: 303, headers: { "Cache-Control": "no-store" } });
}

/**
 * Cashfree's payment page sends the customer's browser here once the attempt ends (the return URL set
 * when the order was created). The browser's request proves nothing, so nothing in it is trusted:
 * settlement re-reads the order and its payments from Cashfree and confirms only a PAID order with a
 * successful payment for the exact amount. The webhook remains the safety net if the customer never returns.
 */
export async function GET(request: NextRequest) {
  const reference = request.nextUrl.searchParams.get("ref");
  if (!reference || !REFERENCE.test(reference)) return back(request, null, "unverified");

  const admin = createAdminClient();
  const limited = await distributedRateLimit(admin, "cashfree-callback-ip", clientIp(request), 30, 300_000);
  if (!limited.allowed) return back(request, reference, "processing");

  const order = await findOrderForPayment(admin, reference).catch((error: unknown) => {
    console.error("[cashfree] callback:", reference, error instanceof Error ? error.message : error);
    return "unreadable" as const;
  });
  if (order === "unreadable") return back(request, reference, "processing");
  if (!order) return back(request, reference, "unverified");

  const result = await settleCashfreePayment(admin, order, "return");
  if (result.ok) return back(request, order.order_reference, "paid");

  console.error("[cashfree] callback settle:", order.order_reference, result.state, result.error);
  // The webhook can still settle a pending payment, so that is shown as "confirming", not "failed".
  if (result.state === "pending") return back(request, order.order_reference, "processing");
  if (result.state === "not_paid" || result.state === "refunded") return back(request, order.order_reference, "failed");
  return back(request, order.order_reference, result.retryable ? "processing" : "review");
}
