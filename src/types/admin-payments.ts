/** What the payments page shows for one ticket order. */

export type PaymentStatus =
  | "confirmed"
  /** The money arrived, but the ticket could not be issued. An administrator has to look at it. */
  | "needs_attention"
  | "awaiting_payment"
  | "expired"
  | "cancelled"
  | "refunded";

export interface PaymentTimelineItem {
  id: string;
  title: string;
  description: string;
  timestamp: string;
  status: "success" | "warning" | "error" | "info";
}

export interface AdminPayment {
  id: string;
  reference: string;
  status: PaymentStatus;
  event: string;
  attendee: string;
  email: string;
  whatsapp: string;
  organization: string;
  seats: number;
  amountPaise: number;
  /** "UPI", "Credit card", … once paid. */
  method: string | null;
  /** Cashfree's payment number, for support and refunds. */
  paymentId: string | null;
  startedAt: string;
  paidAt: string | null;
  /** Why the ticket could not be issued. Only for "needs_attention". */
  problem: string | null;
  timeline: PaymentTimelineItem[];
}
