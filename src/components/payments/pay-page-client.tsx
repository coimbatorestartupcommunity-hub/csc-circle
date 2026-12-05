"use client";

import * as React from "react";
import { Copy, Loader2, Lock, Smartphone } from "lucide-react";
import { Button } from "@/components/ui/button";

/** Razorpay's own full-page payment screen. The customer is redirected there; nothing opens as a pop-up. */
const RAZORPAY_HOSTED_CHECKOUT =
  "https://api.razorpay.com/v1/checkout/embedded";

type Surface = "server" | "in-app" | "desktop" | "mobile-browser";

/**
 * UPI apps (GPay, PhonePe, Paytm) are opened through a link the browser must hand to the phone.
 * App built-in browsers (WhatsApp, Instagram, Facebook, LinkedIn, Android WebView) block that hand-off,
 * and a computer cannot open them at all. Telling the customer up front avoids a payment that "does nothing".
 */
const IN_APP_BROWSER =
  /FBAN|FBAV|FB_IAB|Instagram|WhatsApp|LinkedInApp|Snapchat|Twitter|MicroMessenger|Line\/|GSA\/|; wv\)/i;
const MOBILE_DEVICE = /Android|iPhone|iPad|iPod/i;

function readSurface(): Surface {
  const ua = navigator.userAgent;
  if (IN_APP_BROWSER.test(ua)) return "in-app";
  return MOBILE_DEVICE.test(ua) ? "mobile-browser" : "desktop";
}

const subscribeNever = () => () => {};

function PaymentSurfaceNotice() {
  const surface = React.useSyncExternalStore<Surface>(
    subscribeNever,
    readSurface,
    () => "server",
  );
  const [copied, setCopied] = React.useState(false);
  if (surface === "server" || surface === "mobile-browser") return null;

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  return (
    <div
      role="note"
      className="mb-3 flex gap-3 rounded-xl border border-brand-border bg-brand-cloud p-3.5 text-xs leading-relaxed text-brand-secondary"
    >
      <Smartphone
        className="mt-0.5 size-4 shrink-0 text-brand-accent"
        aria-hidden
      />
      {surface === "in-app" ? (
        <div className="space-y-2">
          <p>
            <span className="font-semibold text-brand-ink">
              Open this page in Chrome or Safari to pay with GPay or PhonePe.
            </span>{" "}
            This app&apos;s built-in browser cannot open UPI apps. Use the menu
            (⋮ or ⋯) and choose &ldquo;Open in browser&rdquo;, or copy the link.
          </p>
          <button
            type="button"
            onClick={copyLink}
            className="inline-flex items-center gap-1.5 rounded-lg border border-brand-border bg-white px-2.5 py-1.5 font-semibold text-brand-ink transition hover:border-brand-accent"
          >
            <Copy className="size-3.5" aria-hidden />
            {copied ? "Link copied" : "Copy payment link"}
          </button>
        </div>
      ) : (
        <p>
          <span className="font-semibold text-brand-ink">
            Paying from a computer?
          </span>{" "}
          Choose UPI on the next page, then scan the QR code with GPay, PhonePe
          or any UPI app, or enter your UPI ID. To pay with an app directly,
          open this page on your phone.
        </p>
      )}
    </div>
  );
}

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
    <>
      <PaymentSurfaceNotice />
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
          {redirecting ? (
            <Loader2 className="size-4 animate-spin" aria-hidden />
          ) : (
            <Lock className="size-4" aria-hidden />
          )}
          {redirecting
            ? "Taking you to the payment page…"
            : `Continue to pay ${amount}`}
        </Button>
      </form>
    </>
  );
}
