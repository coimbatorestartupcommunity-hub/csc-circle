"use client";

import * as React from "react";
import { AlertTriangle, CheckCircle2, Clock, Loader2, ShieldCheck, Ticket, X } from "lucide-react";
import { motion, AnimatePresence, useReducedMotion } from "motion/react";
import { Button } from "@/components/ui/button";
import { BrandLogo } from "@/components/layout/brand-logo";

/** CSC Circle brand colors, mirrored from --brand-accent and --brand-ink in globals.css (Razorpay needs plain hex values). */
const BRAND_ACCENT = "#6d4aff";
const BRAND_INK = "#121826";

export interface RazorpayCheckoutInfo {
  keyId: string;
  orderId: string;
  amount: number; // paise
  currency: string;
}

export interface RazorpayOrderSummary {
  orderReference: string;
  totalRupees: number;
  attendeeCount?: number;
}

interface RazorpaySuccessResponse {
  razorpay_order_id: string;
  razorpay_payment_id: string;
  razorpay_signature: string;
}
interface RazorpayInstance {
  open(): void;
  on(event: "payment.failed", cb: (r: { error?: { description?: string } }) => void): void;
}
interface RazorpayOptions {
  key: string;
  amount: number;
  currency: string;
  order_id: string;
  name: string;
  description: string;
  image: string;
  prefill: { name?: string; email?: string; contact?: string };
  notes: Record<string, string>;
  theme: { color: string; backdrop_color: string };
  retry: { enabled: boolean; max_count: number };
  modal: { ondismiss: () => void; confirm_close: boolean; escape: boolean };
  handler: (r: RazorpaySuccessResponse) => void;
}
declare global {
  interface Window {
    Razorpay?: new (options: RazorpayOptions) => RazorpayInstance;
  }
}

const CHECKOUT_SRC = "https://checkout.razorpay.com/v1/checkout.js";

function loadCheckoutScript(): Promise<boolean> {
  if (typeof window === "undefined") return Promise.resolve(false);
  if (window.Razorpay) return Promise.resolve(true);
  return new Promise((resolve) => {
    const existing = document.querySelector<HTMLScriptElement>(`script[src="${CHECKOUT_SRC}"]`);
    const script = existing ?? document.createElement("script");
    script.addEventListener("load", () => resolve(true), { once: true });
    script.addEventListener("error", () => resolve(false), { once: true });
    if (!existing) {
      script.src = CHECKOUT_SRC;
      script.async = true;
      document.body.appendChild(script);
    }
  });
}

type ModalState = "ready" | "opening" | "verifying" | "confirmed" | "pending" | "failed";

export interface RazorpayCheckoutModalProps {
  isOpen: boolean;
  onClose: () => void;
  order: RazorpayOrderSummary | null;
  razorpay: RazorpayCheckoutInfo | null;
  eventTitle: string;
  attendeeName: string;
  prefill?: { name?: string; email?: string; contact?: string };
  onPaid?: (orderReference: string) => void;
  /** Opens the secure payment window immediately, for pages where the person has already chosen to pay. */
  autoOpen?: boolean;
}

function RazorpayCheckoutModalInner({
  onClose,
  order,
  razorpay,
  eventTitle,
  attendeeName,
  prefill,
  onPaid,
  autoOpen,
}: RazorpayCheckoutModalProps) {
  const reduceMotion = useReducedMotion();
  const [state, setState] = React.useState<ModalState>("ready");
  const [message, setMessage] = React.useState<string>("");
  const lastFailure = React.useRef<string>("");
  const orderReference = order?.orderReference ?? "";

  const verify = React.useCallback(
    async (r: RazorpaySuccessResponse) => {
      setState("verifying");
      try {
        const res = await fetch("/api/payments/razorpay/verify", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(r),
        });
        const data = await res.json().catch(() => ({}));
        if (res.ok && data.ok) {
          setState("confirmed");
          onPaid?.(data.orderReference ?? orderReference);
          return;
        }
        // The money may be taken even when we can't confirm instantly; never say "failed" then.
        setMessage(data.error || "We received your payment and are confirming it.");
        setState(res.status === 202 || res.status === 409 ? "pending" : "failed");
      } catch {
        setMessage("We could not reach our server to confirm your payment. If money was deducted, your pass will be emailed shortly.");
        setState("pending");
      }
    },
    [onPaid, orderReference]
  );

  const openCheckout = React.useCallback(async () => {
    if (!razorpay || !order) return;
    setState("opening");
    setMessage("");
    const ok = await loadCheckoutScript();
    if (!ok || !window.Razorpay) {
      setMessage("Could not load the secure payment window. Check your connection and try again.");
      setState("failed");
      return;
    }
    const rzp = new window.Razorpay({
      key: razorpay.keyId,
      amount: razorpay.amount,
      currency: razorpay.currency,
      order_id: razorpay.orderId,
      name: "Coimbatore Startup Community",
      description: eventTitle.slice(0, 255),
      image: `${window.location.origin}/brand/csc-icon.png`,
      prefill: prefill ?? { name: attendeeName },
      notes: { order_reference: order.orderReference },
      theme: { color: BRAND_ACCENT, backdrop_color: BRAND_INK },
      retry: { enabled: true, max_count: 3 },
      modal: {
        confirm_close: true,
        escape: true,
        ondismiss: () => {
          setState((s) => (s === "verifying" || s === "confirmed" ? s : "ready"));
          if (lastFailure.current) setMessage(lastFailure.current);
        },
      },
      handler: verify,
    });
    rzp.on("payment.failed", (r) => {
      lastFailure.current = r.error?.description || "Payment was not completed.";
    });
    rzp.open();
  }, [razorpay, order, eventTitle, attendeeName, prefill, verify]);

  const autoStarted = React.useRef(false);
  React.useEffect(() => {
    if (autoOpen && !autoStarted.current) {
      autoStarted.current = true;
      void openCheckout();
    }
  }, [autoOpen, openCheckout]);

  if (!order || !razorpay) return null;
  const busy = state === "verifying" || state === "opening";

  const title =
    state === "confirmed" ? "Registration Confirmed" : state === "pending" ? "Confirming Payment" : state === "failed" ? "Payment Unavailable" : "Complete Your Payment";

  return (
    <AnimatePresence>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="rzp-modal-title"
        className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 bg-slate-950/75 backdrop-blur-md overflow-hidden"
      >
        <div aria-live="polite" aria-atomic="true" className="sr-only">{title}</div>
        <motion.div
          initial={reduceMotion ? { opacity: 0 } : { opacity: 0, scale: 0.96, y: 12 }}
          animate={reduceMotion ? { opacity: 1 } : { opacity: 1, scale: 1, y: 0 }}
          transition={{ type: "spring", duration: 0.3, bounce: 0.08 }}
          className="relative w-full max-w-[390px] sm:max-w-[420px] max-h-[90dvh] overflow-y-auto overflow-x-hidden rounded-2xl sm:rounded-3xl bg-white shadow-2xl ring-1 ring-slate-900/10 my-auto flex flex-col"
        >
          <div className="flex items-center justify-between border-b border-slate-100 bg-slate-50/90 px-3.5 sm:px-5 py-2 sm:py-2.5 shrink-0">
            <div className="flex items-center gap-2.5">
              <BrandLogo showWordmark={false} href={null} markSize={28} priority={false} />
              <div>
                <h3 id="rzp-modal-title" className="text-xs sm:text-sm font-bold text-slate-900 tracking-tight">{title}</h3>
                <p className="text-[10px] sm:text-xs text-slate-500 font-mono">{order.orderReference}</p>
              </div>
            </div>
            {!busy && (
              <button
                onClick={onClose}
                className="rounded-full p-1 sm:p-1.5 text-slate-400 hover:bg-slate-200/60 hover:text-slate-700 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-accent/20"
                aria-label="Close checkout"
              >
                <X className="size-4 sm:size-5" />
              </button>
            )}
          </div>

          <div className="p-2.5 sm:p-3.5 pb-6 flex flex-col gap-2">
            {/* Order summary strip, identical to the UPI modal */}
            <div className="flex items-center justify-between rounded-xl bg-brand-ink px-3 py-1.5 sm:py-2 text-white shadow-inner">
              <div className="min-w-0 pr-2">
                <p className="text-[9px] font-semibold text-brand-purple uppercase tracking-wider">Event Pass</p>
                <p className="font-bold text-xs truncate max-w-[190px] sm:max-w-[220px]">{eventTitle}</p>
                <p className="text-[10px] text-slate-400 mt-0.5 truncate max-w-[190px] sm:max-w-[220px]">
                  {attendeeName}
                  {order.attendeeCount && order.attendeeCount > 1 ? ` + ${order.attendeeCount - 1}` : ""}
                </p>
              </div>
              <div className="text-right shrink-0">
                <p className="text-[9px] text-slate-400">Total Payable</p>
                <p className="text-base sm:text-lg font-extrabold tracking-tight text-white">
                  ₹{order.totalRupees.toLocaleString("en-IN")}
                </p>
              </div>
            </div>

            {(state === "ready" || state === "opening") && (
              <>
                {message && (
                  <div className="flex items-start gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] font-semibold text-amber-900">
                    <AlertTriangle className="size-3.5 shrink-0 mt-px" />
                    <span>{message}</span>
                  </div>
                )}
                <Button
                  onClick={openCheckout}
                  disabled={state === "opening"}
                  className="h-10 w-full gap-1.5 bg-brand-accent hover:bg-brand-accent/90 text-white font-semibold text-xs sm:text-sm shadow-md rounded-xl"
                >
                  {state === "opening" ? <Loader2 className="size-3.5 animate-spin" /> : <Ticket className="size-4" />}
                  {state === "opening" ? "Opening secure payment…" : `Pay ₹${order.totalRupees.toLocaleString("en-IN")} securely`}
                </Button>
                <p className="flex items-center justify-center gap-1 text-[10px] text-slate-500">
                  <ShieldCheck className="size-3 text-brand-accent" />
                  UPI, cards, netbanking and wallets. Your entry pass is emailed once payment is confirmed.
                </p>
              </>
            )}

            {state === "verifying" && (
              <div className="flex flex-col items-center py-8 text-center" role="status">
                <Loader2 className="size-8 animate-spin text-brand-accent" />
                <h4 className="mt-3 text-sm font-semibold text-slate-900">Verifying your payment…</h4>
                <p className="mt-1 text-[11px] text-slate-500 max-w-xs">Please keep this window open. This takes a few seconds.</p>
              </div>
            )}

            {state === "confirmed" && (
              <div className="flex flex-col items-center py-6 text-center" role="status">
                <CheckCircle2 className="size-10 text-brand-accent" />
                <h4 className="mt-3 text-sm font-bold text-slate-900">Payment received. You&apos;re in!</h4>
                <p className="mt-1 text-[11px] text-slate-600 max-w-xs leading-relaxed">
                  Your QR event pass is on its way to your email. Reference <span className="font-mono font-bold">{order.orderReference}</span>.
                </p>
                <Button onClick={onClose} className="mt-4 h-9 px-6 bg-brand-accent hover:bg-brand-accent/90 text-white font-semibold text-xs rounded-xl">Done</Button>
              </div>
            )}

            {state === "pending" && (
              <div className="rounded-xl border border-amber-200 bg-amber-50/80 p-3 text-left" role="status">
                <p className="flex items-center gap-1.5 text-xs font-bold text-amber-900"><Clock className="size-3.5" /> We&apos;re confirming your payment</p>
                <p className="mt-1 text-[11px] text-amber-800 leading-relaxed">{message}</p>
                <p className="mt-1 text-[10px] text-amber-800">Do not pay again. Quote <span className="font-mono font-bold">{order.orderReference}</span> if you contact us.</p>
                <Button onClick={onClose} className="mt-3 h-9 w-full bg-brand-accent hover:bg-brand-accent/90 text-white font-semibold text-xs rounded-xl">Close</Button>
              </div>
            )}

            {state === "failed" && (
              <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-left" role="alert">
                <p className="flex items-center gap-1.5 text-xs font-bold text-rose-800"><AlertTriangle className="size-3.5" /> Could not complete payment</p>
                <p className="mt-1 text-[11px] text-rose-700 leading-relaxed">{message || "Something went wrong. You have not been charged."}</p>
                <Button onClick={() => { setState("ready"); setMessage(""); }} className="mt-3 h-9 w-full bg-brand-accent hover:bg-brand-accent/90 text-white font-semibold text-xs rounded-xl">Try again</Button>
              </div>
            )}
          </div>
        </motion.div>
      </div>
    </AnimatePresence>
  );
}

/**
 * Mounts fresh each time it opens (or the order changes), so state always starts
 * at "ready" without resetting it in an effect.
 */
export function RazorpayCheckoutModal(props: RazorpayCheckoutModalProps) {
  if (!props.isOpen || !props.order || !props.razorpay) return null;
  return <RazorpayCheckoutModalInner key={props.order.orderReference} {...props} />;
}
