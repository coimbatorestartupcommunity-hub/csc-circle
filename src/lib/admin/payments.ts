import { METHOD_LABEL } from "@/lib/finance/payment-methods";
import type { Database } from "@/lib/supabase/database.types";
import type { AdminPayment, PaymentStatus, PaymentTimelineItem } from "@/types/admin-payments";

type Order = Database["public"]["Tables"]["event_payment_orders"]["Row"];
type Note = { event_type: string; details: unknown; created_at: string };

const rupees = (paise: number) => `₹${(paise / 100).toLocaleString("en-IN", { minimumFractionDigits: 2 })}`;

/** One ticket order as the payments page shows it: where it stands, and what happened when. */
export function toAdminPayment(order: Order, eventTitle: string, notes: Note[]): AdminPayment {
  const confirmed = order.status === "verified" || order.status === "reconciled";
  const problems = notes.filter((note) => note.event_type === "ticket_not_issued");
  const refund = notes.find((note) => note.event_type === "payment_refunded");
  const status: PaymentStatus = confirmed
    ? "confirmed"
    : refund
      ? "refunded"
      : problems.length || order.status === "needs_review"
        ? "needs_attention"
        : order.status === "expired" || (["pending", "processing"].includes(order.status) && Date.parse(order.expires_at) < Date.now())
          ? "expired"
          : order.status === "pending" || order.status === "processing"
            ? "awaiting_payment"
            : "cancelled";
  const reason = (note: Note) => String((note.details as { reason?: unknown } | null)?.reason ?? "The reason was not recorded.");
  const method = order.cashfree_payment_method ? (METHOD_LABEL[order.cashfree_payment_method.toLowerCase()] ?? order.cashfree_payment_method) : null;
  const amount = rupees(Number(order.amount_paise));

  const timeline: PaymentTimelineItem[] = [{
    id: "started",
    title: "Checkout started",
    description: `${amount} for ${order.attendee_count} ${order.attendee_count === 1 ? "person" : "people"}.`,
    timestamp: order.created_at,
    status: "info",
  }];
  if (order.cashfree_captured_at) {
    timeline.push({
      id: "paid",
      title: "Payment received",
      description: `${amount}${method ? ` by ${method}` : ""}. Checked with Cashfree: payment ${order.cashfree_payment_id ?? "number not recorded"}.`,
      timestamp: order.cashfree_captured_at,
      status: "success",
    });
  }
  problems.forEach((note, i) => timeline.push({ id: `problem-${i}`, title: "Ticket not issued", description: reason(note), timestamp: note.created_at, status: "error" }));
  if (refund) timeline.push({ id: "refund", title: "Payment refunded", description: "Cashfree reports a refund, so no ticket is issued for this order.", timestamp: refund.created_at, status: "warning" });
  if (confirmed) {
    timeline.push({ id: "confirmed", title: "Ticket issued", description: "The QR entry pass, receipt and invoice were sent by email, and the confirmation by WhatsApp.", timestamp: order.matched_at ?? order.updated_at, status: "success" });
  } else if (status === "expired") {
    timeline.push({ id: "expired", title: "Checkout ran out", description: "Nobody paid within the time allowed.", timestamp: order.expires_at, status: "warning" });
  } else if (status === "cancelled") {
    timeline.push({ id: "cancelled", title: "Order closed", description: "It was replaced by a newer order, or closed before anything was paid.", timestamp: order.updated_at, status: "warning" });
  }

  return {
    id: order.id,
    reference: order.order_reference,
    status,
    event: eventTitle,
    attendee: order.full_name,
    email: order.email,
    whatsapp: order.whatsapp,
    organization: order.organization,
    seats: order.attendee_count,
    amountPaise: Number(order.amount_paise),
    method,
    paymentId: order.cashfree_payment_id,
    startedAt: order.created_at,
    paidAt: order.cashfree_captured_at ?? (confirmed ? order.matched_at : null),
    problem: status === "needs_attention" ? (problems.length ? reason(problems[problems.length - 1]) : "The reason was not recorded.") : null,
    timeline,
  };
}
