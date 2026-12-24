import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { ReceiptInput } from "@/lib/finance/event-report";
import { buildInvoicePdf, buildReceiptPdf } from "@/lib/finance/receipt-pdf";
import type { Database } from "@/lib/supabase/database.types";

export interface PayerAttachment {
  filename: string;
  content: Buffer;
  contentType: string;
}

/** What a receipt says about a paid order, found by its reference or by the booking it paid for. Null while it is not paid. */
export async function loadReceipt(
  admin: SupabaseClient<Database>,
  by: { order_reference: string } | { paid_registration_id: string },
): Promise<ReceiptInput | null> {
  const [[column, value]] = Object.entries(by) as [["order_reference" | "paid_registration_id", string]];
  const { data: order } = await admin
    .from("event_payment_orders")
    .select("order_reference,event_id,full_name,email,whatsapp,organization,attendee_count,amount_paise,cashfree_payment_id,cashfree_payment_method,cashfree_captured_at,matched_at")
    .eq(column, value)
    .in("status", ["verified", "reconciled"])
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (!order) return null;
  const { data: event } = await admin.from("events").select("title,starts_at,venue").eq("id", order.event_id).maybeSingle();
  if (!event) return null;
  return {
    orderReference: order.order_reference,
    eventTitle: event.title,
    eventStartsAt: event.starts_at,
    venue: event.venue,
    payerName: order.full_name,
    payerEmail: order.email,
    payerWhatsapp: order.whatsapp,
    payerOrganization: order.organization,
    attendeeCount: order.attendee_count,
    amountPaise: Number(order.amount_paise),
    paymentMethod: order.cashfree_payment_method,
    gatewayPaymentId: order.cashfree_payment_id,
    paidAt: order.cashfree_captured_at ?? order.matched_at,
  };
}

/**
 * The payer's receipt and invoice, as email attachments. Empty (never an error) when the registration was free, is not
 * paid yet, or anything goes wrong, so a document problem can never block the pass email.
 */
export async function buildPayerAttachments(admin: SupabaseClient<Database>, paidRegistrationId: string | null | undefined): Promise<PayerAttachment[]> {
  if (!paidRegistrationId) return [];
  try {
    const input = await loadReceipt(admin, { paid_registration_id: paidRegistrationId });
    if (!input) return [];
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
