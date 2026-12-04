"use client";

import * as React from "react";
import Link from "next/link";
import { CheckCircle2, Lock } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  RazorpayCheckoutModal,
  type RazorpayCheckoutInfo,
  type RazorpayOrderSummary,
} from "@/components/payments/razorpay-checkout-modal";

/** The pay button on the hosted /pay page. Opens the secure payment window and shows the result in CSC Circle's own design. */
export function PayPageClient({
  order,
  razorpay,
  eventTitle,
  attendeeName,
  eventPath,
}: {
  order: RazorpayOrderSummary;
  razorpay: RazorpayCheckoutInfo;
  eventTitle: string;
  attendeeName: string;
  eventPath: string;
}) {
  const [open, setOpen] = React.useState(false);
  const [paid, setPaid] = React.useState(false);
  const amount = `₹${order.totalRupees.toLocaleString("en-IN")}`;

  if (paid) {
    return (
      <div className="flex flex-col items-center gap-3 rounded-2xl bg-brand-purple/60 p-6 text-center ring-1 ring-brand-border" role="status">
        <CheckCircle2 className="size-10 text-brand-accent" aria-hidden />
        <h2 className="text-lg font-bold text-brand-ink">Payment received. You&apos;re in!</h2>
        <p className="max-w-sm text-sm leading-relaxed text-brand-secondary">
          Your QR entry pass and receipt are on their way to your email, and we will confirm on WhatsApp as well.
        </p>
        <Link href={eventPath} className="mt-1 text-sm font-semibold text-brand-accent hover:underline">
          View event details
        </Link>
      </div>
    );
  }

  return (
    <>
      <Button
        onClick={() => setOpen(true)}
        className="h-12 w-full gap-2 rounded-xl bg-brand-accent text-sm font-semibold text-white shadow-sm transition hover:bg-brand-accent/90 focus-visible:ring-2 focus-visible:ring-brand-accent/40 focus-visible:ring-offset-2"
      >
        <Lock className="size-4" aria-hidden />
        Pay {amount} Securely
      </Button>
      <RazorpayCheckoutModal
        isOpen={open}
        onClose={() => setOpen(false)}
        order={order}
        razorpay={razorpay}
        eventTitle={eventTitle}
        attendeeName={attendeeName}
        onPaid={() => setPaid(true)}
        autoOpen
      />
    </>
  );
}
