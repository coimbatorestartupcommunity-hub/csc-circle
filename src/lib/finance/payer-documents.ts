import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { buildInvoicePdf, buildReceiptPdf } from "@/lib/finance/receipt-pdf";

/**
 * The payer's receipt and invoice, as email attachments.
 *
 * Looks up the paid order behind a registration and builds both PDFs. Returns an empty list (never throws) when the
 * registration was free, is not paid yet, or anything goes wrong, so a document problem can never block the pass email.
 */
export interface PayerAttachment {
  filename: string;
  content: Buffer;
  contentType: string;
}

// The order and finance columns are newer than the generated Supabase types.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type LooseClient = { from: (table: string) => any };

export async function buildPayerAttachments(admin: SupabaseClient<never>, paidRegistrationId: string | null | undefined): Promise<PayerAttachment[]> {
  if (!paidRegistrationId) return [];
  try {
    const db = admin as unknown as LooseClient;
    const { data: order } = await db
      .from("event_payment_orders")
      .select("order_reference,event_id,full_name,email,whatsapp,organization,attendee_count,amount_paise,status,cashfree_payment_id,cashfree_payment_method,cashfree_captured_at,razorpay_payment_id,razorpay_payment_method,razorpay_captured_at,matched_at")
      .eq("paid_registration_id", paidRegistrationId)
      .in("status", ["verified", "reconciled"])
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (!order) return [];
    const { data: event } = await db.from("events").select("title,starts_at,venue").eq("id", order.event_id).maybeSingle();
    if (!event) return [];

    const input = {
      orderReference: order.order_reference as string,
      eventTitle: event.title as string,
      eventStartsAt: event.starts_at as string,
      venue: (event.venue as string | null) ?? null,
      payerName: order.full_name as string,
      payerEmail: order.email as string,
      payerWhatsapp: (order.whatsapp as string | null) ?? null,
      payerOrganization: (order.organization as string | null) ?? null,
      attendeeCount: Number(order.attendee_count),
      amountPaise: Number(order.amount_paise),
      paymentMethod: ((order.cashfree_payment_method ?? order.razorpay_payment_method) as string | null) ?? null,
      gatewayPaymentId: ((order.cashfree_payment_id ?? order.razorpay_payment_id) as string | null) ?? null,
      paidAt: ((order.cashfree_captured_at ?? order.razorpay_captured_at ?? order.matched_at) as string | null) ?? null,
    };
    const [receipt, invoice] = await Promise.all([buildReceiptPdf(input), buildInvoicePdf(input)]);
    const suffix = input.orderReference.replace(/^CSC-ORD-/, "");
    return [
      { filename: `Receipt-CSC-RCT-${suffix}.pdf`, content: Buffer.from(receipt), contentType: "application/pdf" },
      { filename: `Invoice-CSC-INV-${suffix}.pdf`, content: Buffer.from(invoice), contentType: "application/pdf" },
    ];
  } catch (err) {
    console.warn("[finance] payer documents unavailable:", err instanceof Error ? err.message : err);
    return [];
  }
}
