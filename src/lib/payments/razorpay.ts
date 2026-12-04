/**
 * Razorpay Payment Gateway Integration
 *
 * Provides order creation, payment links, and webhook verification
 * for CSC Circle event ticketing and payments.
 *
 * @module lib/payments/razorpay
 */

import "server-only";
import Razorpay from "razorpay";
import crypto from "crypto";
import { CircuitBreakerOpenError, CircuitBreakerTimeoutError, withCircuitBreaker } from "@/lib/circuit-breaker";

// ---------------------------------------------------------------------------
// Configuration & Client Initialization
// ---------------------------------------------------------------------------

// Canonical names first; the Vercel project currently stores the keys as
// "Razorpay_Live_API_Key" / "Razorpay_Live_Key_Secret", so accept those too.
const RAZORPAY_KEY_ID = process.env.RAZORPAY_KEY_ID || process.env.Razorpay_Live_API_Key;
const RAZORPAY_KEY_SECRET = process.env.RAZORPAY_KEY_SECRET || process.env.Razorpay_Live_Key_Secret;
const RAZORPAY_WEBHOOK_SECRET = process.env.RAZORPAY_WEBHOOK_SECRET || process.env.Razorpay_Webhook_Secret;

/** True when a webhook signing secret is present in this runtime. */
export function isWebhookSecretConfigured(): boolean {
  return !!RAZORPAY_WEBHOOK_SECRET;
}

/**
 * Check if Razorpay is configured
 */
export function isRazorpayConfigured(): boolean {
  return !!(RAZORPAY_KEY_ID && RAZORPAY_KEY_SECRET);
}

/**
 * Get Razorpay client instance (lazy initialization)
 */
function getRazorpayClient(): Razorpay {
  if (!RAZORPAY_KEY_ID || !RAZORPAY_KEY_SECRET) {
    throw new Error(
      "Razorpay not configured. Set RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET environment variables."
    );
  }

  return new Razorpay({
    key_id: RAZORPAY_KEY_ID,
    key_secret: RAZORPAY_KEY_SECRET,
  });
}

/**
 * Get the publishable key ID for client-side checkout
 */
export function getRazorpayKeyId(): string {
  if (!RAZORPAY_KEY_ID) {
    throw new Error("RAZORPAY_KEY_ID not configured");
  }
  return RAZORPAY_KEY_ID;
}

// ---------------------------------------------------------------------------
// Resilience: every call to the payment provider has a time limit and a circuit breaker
// ---------------------------------------------------------------------------

/** Thrown when the payment provider is slow or down, so callers can show a calm, honest message. */
export class PaymentProviderUnavailableError extends Error {
  constructor() {
    super("The payment provider is not responding right now. Please try again in a minute.");
    this.name = "PaymentProviderUnavailableError";
  }
}

/** A 4xx answer means the provider is up and our request was the problem, so it is not an outage. */
function isProviderOutage(error: unknown): boolean {
  const status = (error as { statusCode?: number } | null)?.statusCode;
  return !(typeof status === "number" && status >= 400 && status < 500);
}

/**
 * Runs one provider call with a 12 second limit. After 5 outage-type failures in a row the breaker
 * opens for 30 seconds and calls fail instantly instead of piling up behind a hung connection.
 * The breaker state lives in each server instance, which is enough to stop a pile-up.
 */
function callProvider<T>(action: () => Promise<T>): Promise<T> {
  return withCircuitBreaker("razorpay", () => action(), undefined, {
    timeoutMs: 12_000,
    failureThreshold: 5,
    recoveryTimeoutMs: 30_000,
    shouldTrip: isProviderOutage,
  }).catch((error: unknown) => {
    if (error instanceof CircuitBreakerOpenError || error instanceof CircuitBreakerTimeoutError) {
      throw new PaymentProviderUnavailableError();
    }
    throw error;
  });
}

// ---------------------------------------------------------------------------
// Order Creation
// ---------------------------------------------------------------------------

export interface CreateOrderInput {
  /** Amount in paise (smallest currency unit). ₹799 = 79900 paise */
  amount: number;
  /** ISO currency code, default INR */
  currency?: string;
  /** Unique receipt identifier for your records (e.g., CSC-ORD-XXXXXXXX) */
  receipt: string;
  /** Additional notes attached to the order */
  notes?: Record<string, string>;
}

export interface RazorpayOrder {
  id: string;
  entity: string;
  amount: number;
  amount_paid: number;
  amount_due: number;
  currency: string;
  receipt: string;
  status: "created" | "attempted" | "paid";
  notes: Record<string, string>;
  created_at: number;
}

/**
 * Create a Razorpay order for checkout
 *
 * @example
 * const order = await createRazorpayOrder({
 *   amount: 79900, // ₹799 in paise
 *   receipt: "CSC-ORD-20261204-001",
 *   notes: { event_id: "uuid", attendee_name: "John Doe" }
 * });
 */
export async function createRazorpayOrder(
  input: CreateOrderInput
): Promise<RazorpayOrder> {
  const client = getRazorpayClient();

  const order = await callProvider(() => client.orders.create({
    amount: input.amount,
    currency: input.currency || "INR",
    receipt: input.receipt,
    notes: input.notes || {},
  }));

  return order as RazorpayOrder;
}

// ---------------------------------------------------------------------------
// Admin self-test
// ---------------------------------------------------------------------------

export interface CheckoutSelfTestResult {
  ok: boolean;
  /** "live" or "test", read from the key id prefix. The key itself is never returned. */
  keyMode: "live" | "test" | "unknown";
  keyConfigured: boolean;
  webhookSecretConfigured: boolean;
  orderCreated: boolean;
  orderReadBack: boolean;
  orderId?: string;
  amountPaise?: number;
  currency?: string;
  status?: string;
  error?: string;
}

/**
 * Proves the payment keys work against the provider, without taking any money: creates an unpaid
 * 1 rupee order, reads it back, and reports the key mode and webhook-secret presence. The order
 * is never paid and simply expires. Secrets are never returned.
 */
export async function runCheckoutSelfTest(): Promise<CheckoutSelfTestResult> {
  const keyConfigured = isRazorpayConfigured();
  const base: CheckoutSelfTestResult = {
    ok: false,
    keyMode: RAZORPAY_KEY_ID?.startsWith("rzp_live_") ? "live" : RAZORPAY_KEY_ID?.startsWith("rzp_test_") ? "test" : "unknown",
    keyConfigured,
    webhookSecretConfigured: isWebhookSecretConfigured(),
    orderCreated: false,
    orderReadBack: false,
  };
  if (!keyConfigured) return { ...base, error: "Payment keys are not configured in this environment." };

  try {
    const client = getRazorpayClient();
    const created = (await callProvider(() => client.orders.create({
      amount: 100,
      currency: "INR",
      receipt: `selftest-${Date.now()}`,
      notes: { purpose: "admin checkout self-test, never paid" },
    }))) as RazorpayOrder;
    const readBack = (await callProvider(() => client.orders.fetch(created.id))) as RazorpayOrder;
    const matches = readBack.id === created.id && readBack.amount === 100 && readBack.currency === "INR";
    return {
      ...base,
      ok: matches && base.webhookSecretConfigured,
      orderCreated: true,
      orderReadBack: matches,
      orderId: created.id,
      amountPaise: readBack.amount,
      currency: readBack.currency,
      status: readBack.status,
      error: matches ? (base.webhookSecretConfigured ? undefined : "Webhook secret is missing, so confirmations by notification will be rejected.") : "The order read back from the provider did not match.",
    };
  } catch (err) {
    const e = err as { error?: { description?: string }; statusCode?: number; message?: string };
    return { ...base, error: e?.error?.description ?? e?.message ?? "The payment provider rejected the request." };
  }
}

// ---------------------------------------------------------------------------
// Payment Links (for WhatsApp / SMS delivery)
// ---------------------------------------------------------------------------

export interface CreatePaymentLinkInput {
  /** Amount in paise */
  amount: number;
  /** ISO currency code, default INR */
  currency?: string;
  /** Description shown on payment page */
  description: string;
  /** Customer details */
  customer: {
    name: string;
    email: string;
    /** Phone number with country code (e.g., +919876543210) */
    contact: string;
  };
  /** Notification preferences */
  notify?: {
    sms?: boolean;
    email?: boolean;
  };
  /** URL to redirect after successful payment */
  callback_url?: string;
  /** HTTP method for callback (get or post) */
  callback_method?: "get" | "post";
  /** Link expiry time in seconds (default: 15 minutes = 900) */
  expire_by?: number;
  /** Additional reference data */
  notes?: Record<string, string>;
  /** Reference ID for your records */
  reference_id?: string;
}

export interface RazorpayPaymentLink {
  id: string;
  short_url: string;
  amount: number;
  currency: string;
  status: "created" | "paid" | "cancelled" | "expired";
  description: string;
  customer: {
    name: string;
    email: string;
    contact: string;
  };
  created_at: number;
  expire_by: number;
  reference_id?: string;
  notes: Record<string, string>;
}

/**
 * Create a payment link that can be shared via WhatsApp/SMS
 *
 * @example
 * const link = await createPaymentLink({
 *   amount: 79900,
 *   description: "Women Entrepreneurs Networking Meet - Dec 19, 2026",
 *   customer: { name: "Jane Doe", email: "jane@example.com", contact: "+919876543210" },
 *   callback_url: "https://csc.logicintelligencetechnologies.in/events/confirm",
 *   reference_id: "CSC-ORD-20261204-001"
 * });
 * // Send link.short_url via WhatsApp
 */
export async function createPaymentLink(
  input: CreatePaymentLinkInput
): Promise<RazorpayPaymentLink> {
  const client = getRazorpayClient();

  // Default expiry: 24 hours from now
  const defaultExpiry = Math.floor(Date.now() / 1000) + 86400;

  const paymentLink = await callProvider(() => client.paymentLink.create({
    amount: input.amount,
    currency: input.currency || "INR",
    description: input.description,
    customer: {
      name: input.customer.name,
      email: input.customer.email,
      contact: input.customer.contact,
    },
    notify: {
      sms: input.notify?.sms ?? false,
      email: input.notify?.email ?? false,
    },
    callback_url: input.callback_url,
    callback_method: input.callback_method || "get",
    expire_by: input.expire_by || defaultExpiry,
    notes: input.notes || {},
    reference_id: input.reference_id,
  }));

  return paymentLink as unknown as RazorpayPaymentLink;
}

/**
 * Fetch payment link by ID
 */
export async function fetchPaymentLink(
  linkId: string
): Promise<RazorpayPaymentLink> {
  const client = getRazorpayClient();
  const link = await callProvider(() => client.paymentLink.fetch(linkId));
  return link as unknown as RazorpayPaymentLink;
}

// ---------------------------------------------------------------------------
// Payment Verification
// ---------------------------------------------------------------------------

export interface VerifyPaymentInput {
  razorpay_order_id: string;
  razorpay_payment_id: string;
  razorpay_signature: string;
}

/**
 * Verify payment signature after checkout completion
 *
 * This MUST be called on the server after the client completes checkout
 * to ensure the payment is authentic.
 *
 * @returns true if signature is valid, false otherwise
 */
export function verifyPaymentSignature(input: VerifyPaymentInput): boolean {
  if (!RAZORPAY_KEY_SECRET) {
    throw new Error("RAZORPAY_KEY_SECRET not configured");
  }

  const body = `${input.razorpay_order_id}|${input.razorpay_payment_id}`;
  const expectedSignature = crypto
    .createHmac("sha256", RAZORPAY_KEY_SECRET)
    .update(body)
    .digest("hex");

  return safeEqualHex(expectedSignature, input.razorpay_signature);
}

// ---------------------------------------------------------------------------
// Webhook Verification
// ---------------------------------------------------------------------------

/**
 * Verify Razorpay webhook signature
 *
 * @param body - Raw request body as string
 * @param signature - X-Razorpay-Signature header value
 * @returns true if signature is valid
 */
export function verifyWebhookSignature(
  body: string,
  signature: string
): boolean {
  if (!RAZORPAY_WEBHOOK_SECRET) {
    console.warn("[razorpay] RAZORPAY_WEBHOOK_SECRET not configured, skipping verification");
    return false;
  }

  const expectedSignature = crypto
    .createHmac("sha256", RAZORPAY_WEBHOOK_SECRET)
    .update(body)
    .digest("hex");

  return safeEqualHex(expectedSignature, signature);
}

/** Constant-time compare that returns false (never throws) on length mismatch. */
function safeEqualHex(expected: string, provided: string): boolean {
  const a = Buffer.from(expected);
  const b = Buffer.from(provided || "");
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

// ---------------------------------------------------------------------------
// Payment Fetch
// ---------------------------------------------------------------------------

export interface RazorpayPayment {
  id: string;
  entity: string;
  amount: number;
  currency: string;
  status: "created" | "authorized" | "captured" | "refunded" | "failed";
  order_id: string;
  method: string;
  description: string;
  email: string;
  contact: string;
  notes: Record<string, string>;
  created_at: number;
  captured: boolean;
  vpa?: string;
  bank?: string;
  wallet?: string;
  card_id?: string;
}

/**
 * Fetch payment details by payment ID
 */
export async function fetchPayment(paymentId: string): Promise<RazorpayPayment> {
  const client = getRazorpayClient();
  const payment = await callProvider(() => client.payments.fetch(paymentId));
  return payment as unknown as RazorpayPayment;
}

// ---------------------------------------------------------------------------
// Webhook Event Types
// ---------------------------------------------------------------------------

export type RazorpayWebhookEvent =
  | "payment.authorized"
  | "payment.captured"
  | "payment.failed"
  | "order.paid"
  | "payment_link.paid"
  | "payment_link.expired"
  | "payment_link.cancelled"
  | "refund.created"
  | "refund.processed";

export interface RazorpayWebhookPayload {
  entity: string;
  account_id: string;
  event: RazorpayWebhookEvent;
  contains: string[];
  payload: {
    payment?: { entity: RazorpayPayment };
    order?: { entity: RazorpayOrder };
    payment_link?: { entity: RazorpayPaymentLink };
  };
  created_at: number;
}

// ---------------------------------------------------------------------------
// Utility Functions
// ---------------------------------------------------------------------------

/**
 * Convert rupees to paise (smallest currency unit)
 */
export function rupeesToPaise(rupees: number): number {
  return Math.round(rupees * 100);
}

/**
 * Convert paise to rupees
 */
export function paiseToRupees(paise: number): number {
  return paise / 100;
}

/**
 * Format amount in INR for display
 */
export function formatINR(paise: number): string {
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  }).format(paiseToRupees(paise));
}
