"use client";

import * as React from "react";
import { Loader2, Lock } from "lucide-react";
import { Button } from "@/components/ui/button";

/** Razorpay's own full-page payment screen. The customer is redirected there; nothing opens as a pop-up. */
const RAZORPAY_HOSTED_CHECKOUT = "https://api.razorpay.com/v1/checkout/embedded";

export interface HostedCheckout {
  keyId: string;
  orderId: string;
  /** Absolute URL Razorpay sends the customer to after the attempt. Verified on the server. */
  callbackUrl: string;
  /** Absolute URL for "back"/cancel on Razorpay's page. */
  cancelUrl: string;
  businessName: string;
  logoUrl: string;
  themeColor: string;
  prefill: { name: string; email: string; contact: string };
  orderReference: string;
}

/** "Continue to pay" on the /pay review page: a plain form that moves the browser to Razorpay's payment page. */
export function PayPageClient({
  checkout,
  description,
  totalRupees,
}: {
  checkout: HostedCheckout;
  description: string;
  totalRupees: number;
}) {
  const [redirecting, setRedirecting] = React.useState(false);
  const amount = `₹${totalRupees.toLocaleString("en-IN")}`;

  const fields: [string, string][] = [
    ["key_id", checkout.keyId],
    ["order_id", checkout.orderId],
    ["name", checkout.businessName],
    ["description", description.slice(0, 255)],
    ["image", checkout.logoUrl],
    ["prefill[name]", checkout.prefill.name],
    ["prefill[email]", checkout.prefill.email],
    ["prefill[contact]", checkout.prefill.contact],
    ["notes[order_reference]", checkout.orderReference],
    ["theme[color]", checkout.themeColor],
    ["callback_url", checkout.callbackUrl],
    ["cancel_url", checkout.cancelUrl],
  ];

  return (
    <form
      method="POST"
      action={RAZORPAY_HOSTED_CHECKOUT}
      // Lock the button once the browser starts moving, so a double tap cannot submit twice.
      onSubmit={() => setRedirecting(true)}
    >
      {fields.map(([name, value]) => (
        <input key={name} type="hidden" name={name} value={value} />
      ))}
      <Button
        type="submit"
        disabled={redirecting}
        className="h-12 w-full gap-2 rounded-xl bg-brand-accent text-sm font-semibold text-white shadow-sm transition hover:bg-brand-accent/90 focus-visible:ring-2 focus-visible:ring-brand-accent focus-visible:ring-offset-2"
      >
        {redirecting ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <Lock className="size-4" aria-hidden />}
        {redirecting ? "Taking you to the payment page…" : `Continue to pay ${amount}`}
      </Button>
    </form>
  );
}
