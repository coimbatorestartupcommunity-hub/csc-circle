import { recordActivity, reservedAccess } from "@/lib/admin/reserved-access";
import { authResponse } from "@/lib/auth/http";
import { createAdminClient } from "@/lib/supabase/admin";
import { buildReceiptPdf } from "@/lib/finance/event-report";

/** Payment receipt PDF for one settled order (issued by Logic Intelligence Technologies, no GST). */
export async function GET(_request: Request, { params }: { params: Promise<{ orderReference: string }> }) {
  const { admin: owner, refusal } = await reservedAccess("data.export");
  if (refusal) return refusal;

  const { orderReference } = await params;
  if (!/^CSC-ORD-[0-9A-Z]{8,32}$/.test(orderReference)) return authResponse({ error: "Not found" }, 404);

  const admin = createAdminClient();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const db = admin as unknown as { from: (t: string) => any };
  const { data: order } = await db
    .from("event_payment_orders")
    .select("order_reference,event_id,full_name,email,attendee_count,amount_paise,status,cashfree_payment_id,cashfree_payment_method,cashfree_captured_at,razorpay_payment_id,razorpay_payment_method,razorpay_captured_at,matched_at")
    .eq("order_reference", orderReference)
    .maybeSingle();
  if (!order) return authResponse({ error: "Order not found." }, 404);
  if (order.status !== "reconciled" && order.status !== "verified") return authResponse({ error: "A receipt is only available for paid orders." }, 409);

  const { data: event } = await db.from("events").select("title,starts_at,venue").eq("id", order.event_id).maybeSingle();
  if (!event) return authResponse({ error: "Event not found." }, 404);

  const pdf = await buildReceiptPdf({
    orderReference: order.order_reference,
    eventTitle: event.title,
    eventStartsAt: event.starts_at,
    venue: event.venue ?? null,
    payerName: order.full_name,
    payerEmail: order.email,
    attendeeCount: order.attendee_count,
    amountPaise: Number(order.amount_paise),
    paymentMethod: order.cashfree_payment_method ?? order.razorpay_payment_method ?? null,
    gatewayPaymentId: order.cashfree_payment_id ?? order.razorpay_payment_id ?? null,
    paidAt: order.cashfree_captured_at ?? order.razorpay_captured_at ?? order.matched_at ?? null,
  });
  await recordActivity(owner, "export.receipt", { type: "payment", id: order.order_reference }, { title: event.title, name: order.full_name });
  return new Response(Buffer.from(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="receipt-${order.order_reference}.pdf"`,
      "Cache-Control": "private, no-store",
    },
  });
}
