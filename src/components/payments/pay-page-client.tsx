"use client";

import * as React from "react";
import { Copy, Loader2, Lock, Smartphone } from "lucide-react";
import { Button } from "@/components/ui/button";

const CASHFREE_SCRIPT = "https://sdk.cashfree.com/js/v3/cashfree.js";

interface CashfreeInstance {
  checkout: (options: {
    paymentSessionId: string;
    redirectTarget?: "_self" | "_blank" | "_top" | "_parent" | "_modal";
  }) => Promise<{ error?: { message?: string } } | void>;
}
type CashfreeFactory = (config: { mode: "sandbox" | "production" }) => CashfreeInstance;

declare global {
  interface Window {
    Cashfree?: CashfreeFactory;
  }
}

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
  /** Cashfree checkout session for this order, created on the server. */
  paymentSessionId: string;
  mode: "sandbox" | "production";
  orderReference: string;
}

/** Waits for Cashfree.js, which is requested as soon as the page opens. */
function loadCashfree(): Promise<CashfreeFactory | null> {
  return new Promise((resolve) => {
    if (window.Cashfree) return resolve(window.Cashfree);
    let script = document.querySelector<HTMLScriptElement>(`script[src="${CASHFREE_SCRIPT}"]`);
    if (!script) {
      script = document.createElement("script");
      script.src = CASHFREE_SCRIPT;
      script.async = true;
      document.body.appendChild(script);
    }
    const done = () => resolve(window.Cashfree ?? null);
    script.addEventListener("load", done, { once: true });
    script.addEventListener("error", () => resolve(null), { once: true });
    // A script that finished loading before the listeners were attached.
    if (window.Cashfree) done();
  });
}

/**
 * "Continue to pay" on the /pay review page. It moves this same browser tab to Cashfree's own payment
 * page (no pop-up), which shows UPI apps, cards, netbanking and wallets. Cashfree then sends the
 * customer back to our server, which re-checks the payment before confirming anything.
 */
export function PayPageClient({
  checkout,
  totalRupees,
}: {
  checkout: HostedCheckout;
  description?: string;
  totalRupees: number;
}) {
  const [redirecting, setRedirecting] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const amount = `₹${totalRupees.toLocaleString("en-IN")}`;

  // Start loading Cashfree.js when the page opens so it is ready before the customer taps the button.
  React.useEffect(() => {
    void loadCashfree();
  }, []);

  async function continueToPay(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (redirecting) return;
    setError(null);
    setRedirecting(true);
    const Cashfree = await loadCashfree();
    if (!Cashfree) {
      setRedirecting(false);
      setError("The secure payment page could not be loaded. Check your connection and try again.");
      return;
    }
    try {
      const result = await Cashfree({ mode: checkout.mode }).checkout({
        paymentSessionId: checkout.paymentSessionId,
        redirectTarget: "_self",
      });
      // On success the browser leaves this page. Only a refusal comes back here.
      if (result && result.error) {
        setRedirecting(false);
        setError(result.error.message || "We could not open the payment page. Please try again.");
      }
    } catch {
      setRedirecting(false);
      setError("We could not open the payment page. Please try again.");
    }
  }

  return (
    <>
      <PaymentSurfaceNotice />
      <form onSubmit={continueToPay}>
        <Button
          type="submit"
          disabled={redirecting}
          className="h-12 w-full gap-2 rounded-xl bg-brand-accent text-sm font-semibold text-white shadow-sm transition hover:bg-brand-accent/90 focus-visible:ring-2 focus-visible:ring-brand-accent focus-visible:ring-offset-2 disabled:opacity-80"
        >
          {redirecting ? (
            <Loader2 className="size-4 animate-spin" aria-hidden />
          ) : (
            <Lock className="size-4" aria-hidden />
          )}
          {redirecting ? "Opening secure payment…" : `Continue to pay ${amount}`}
        </Button>
        {error ? (
          <p role="alert" className="mt-2 text-center text-xs font-medium text-red-700">
            {error}
          </p>
        ) : null}
      </form>
    </>
  );
}
