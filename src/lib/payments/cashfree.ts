/**
 * Cashfree Payment Gateway Integration
 *
 * Order creation, payment lookup and webhook verification for CSC Circle event ticketing.
 * Talks to Cashfree's REST API directly (no SDK), so there is nothing extra to install.
 *
 * Money rule: Cashfree amounts are decimal RUPEES ("799.00"); everything stored in our database is
 * PAISE (79900). The two helpers at the bottom are the only place that converts.
 *
 * @module lib/payments/cashfree
 */

import "server-only";
import crypto from "crypto";
import { CircuitBreakerOpenError, CircuitBreakerTimeoutError, withCircuitBreaker } from "@/lib/circuit-breaker";

// ---------------------------------------------------------------------------
// Configuration
// ---------------------------------------------------------------------------

const API_VERSION = "2025-01-01";

export type CashfreeMode = "sandbox" | "production";

function appId(): string | undefined {
  return process.env.CASHFREE_APP_ID?.trim() || undefined;
}

function secretKey(): string | undefined {
  return process.env.CASHFREE_SECRET_KEY?.trim() || undefined;
}

/**
 * "production" or "sandbox". CASHFREE_ENV wins; without it the mode is read from the secret key
 * (Cashfree live secrets contain "_prod_"), and anything unclear falls back to the safe sandbox.
 */
export function getCashfreeMode(): CashfreeMode {
  const explicit = process.env.CASHFREE_ENV?.trim().toLowerCase();
  if (explicit === "production" || explicit === "sandbox") return explicit;
  return secretKey()?.includes("_prod_") ? "production" : "sandbox";
}

function apiBase(): string {
  return getCashfreeMode() === "production" ? "https://api.cashfree.com/pg" : "https://sandbox.cashfree.com/pg";
}

/** True when the key pair is present in this runtime. */
export function isCashfreeConfigured(): boolean {
  return !!(appId() && secretKey());
}

/** The webhook signature is made with the same secret key, so there is no separate webhook secret. */
export function isWebhookSecretConfigured(): boolean {
  return !!secretKey();
}

// ---------------------------------------------------------------------------
// Resilience: every call has a time limit and a circuit breaker
// ---------------------------------------------------------------------------

/** Thrown when the payment provider is slow or down, so callers can show a calm, honest message. */
export class PaymentProviderUnavailableError extends Error {
  constructor() {
    super("The payment provider is not responding right now. Please try again in a minute.");
    this.name = "PaymentProviderUnavailableError";
  }
}

/** An error answer from Cashfree (the provider is up, our request or the order was the problem). */
export class CashfreeApiError extends Error {
  constructor(
    message: string,
    readonly statusCode: number,
    readonly code?: string,
  ) {
    super(message);
    this.name = "CashfreeApiError";
  }
}

/** A 4xx answer means the provider is up and our request was the problem, so it is not an outage. */
function isProviderOutage(error: unknown): boolean {
  const status = (error as { statusCode?: number } | null)?.statusCode;
  return !(typeof status === "number" && status >= 400 && status < 500);
}

function callProvider<T>(action: () => Promise<T>): Promise<T> {
  return withCircuitBreaker("cashfree", () => action(), undefined, {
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

async function request<T>(method: "GET" | "POST", path: string, body?: unknown): Promise<T> {
  const id = appId();
  const secret = secretKey();
  if (!id || !secret) {
    throw new Error("Cashfree not configured. Set CASHFREE_APP_ID and CASHFREE_SECRET_KEY environment variables.");
  }
  return callProvider(async () => {
    const res = await fetch(`${apiBase()}${path}`, {
      method,
      headers: {
        "x-client-id": id,
        "x-client-secret": secret,
        "x-api-version": API_VERSION,
        accept: "application/json",
        ...(body ? { "content-type": "application/json" } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
      cache: "no-store",
      signal: AbortSignal.timeout(10_000),
    });
    const data = (await res.json().catch(() => ({}))) as { message?: string; code?: string };
    if (!res.ok) {
      throw new CashfreeApiError(data.message || `Cashfree request failed (${res.status})`, res.status, data.code);
    }
    return data as T;
  });
}

// ---------------------------------------------------------------------------
// Orders
// ---------------------------------------------------------------------------

export interface CashfreeOrder {
  cf_order_id: string | number;
  order_id: string;
  order_amount: number;
  order_currency: string;
  order_status: "ACTIVE" | "PAID" | "EXPIRED" | "TERMINATED" | "TERMINATION_REQUESTED";
  payment_session_id: string;
  order_expiry_time?: string;
}

export interface CreateCashfreeOrderInput {
  /** Our order reference, used as Cashfree's order_id (letters, digits, "_" and "-", up to 45 characters). */
  orderId: string;
  /** Amount in paise. 79900 = Rs 799. */
  amountPaise: number;
  customer: { id: string; name: string; email: string; phone: string };
  /** Where Cashfree sends the customer's browser after the attempt. */
  returnUrl: string;
  /** Server-to-server notification address for this order. */
  notifyUrl: string;
  /** Latest time the order can be paid. Cashfree needs at least 15 minutes. */
  expiresAt: Date;
  tags?: Record<string, string>;
}

/** Cashfree wants a bare 10 digit Indian number, or a "+" number for other countries. */
export function cashfreePhone(raw: string): string {
  const digits = raw.replace(/\D/g, "");
  if (digits.length === 10) return digits;
  if (digits.length === 12 && digits.startsWith("91")) return digits.slice(2);
  if (digits.length === 11 && digits.startsWith("0")) return digits.slice(1);
  return raw.trim().startsWith("+") ? `+${digits}` : digits;
}

/** Cashfree's customer_id allows only letters, digits, "_" and "-". */
export function cashfreeCustomerId(seed: string): string {
  return `csc_${crypto.createHash("sha256").update(seed.trim().toLowerCase()).digest("hex").slice(0, 24)}`;
}

export async function createCashfreeOrder(input: CreateCashfreeOrderInput): Promise<CashfreeOrder> {
  const minimumExpiry = Date.now() + 20 * 60_000;
  const maximumExpiry = Date.now() + 29 * 86_400_000;
  const expiry = new Date(Math.min(Math.max(input.expiresAt.getTime(), minimumExpiry), maximumExpiry));

  return request<CashfreeOrder>("POST", "/orders", {
    order_id: input.orderId,
    order_amount: paiseToRupees(input.amountPaise),
    order_currency: "INR",
    customer_details: {
      customer_id: input.customer.id,
      customer_name: input.customer.name.slice(0, 100),
      customer_email: input.customer.email,
      customer_phone: cashfreePhone(input.customer.phone),
    },
    order_meta: { return_url: input.returnUrl, notify_url: input.notifyUrl },
    order_expiry_time: expiry.toISOString(),
    order_note: "CSC Circle event ticket",
    order_tags: input.tags,
  });
}

export function fetchCashfreeOrder(orderId: string): Promise<CashfreeOrder> {
  return request<CashfreeOrder>("GET", `/orders/${encodeURIComponent(orderId)}`);
}

export interface CashfreePayment {
  cf_payment_id: string | number;
  order_id: string;
  payment_status: "SUCCESS" | "NOT_ATTEMPTED" | "FAILED" | "USER_DROPPED" | "VOID" | "CANCELLED" | "PENDING";
  payment_amount: number;
  payment_currency: string;
  payment_message?: string;
  payment_time?: string;
  payment_completion_time?: string;
  bank_reference?: string;
  /** "upi", "credit_card", "debit_card", "net_banking", "wallet", ... */
  payment_group?: string;
}

/** Every payment attempt for an order. An order that was never attempted returns an empty list. */
export async function fetchCashfreePayments(orderId: string): Promise<CashfreePayment[]> {
  const rows = await request<CashfreePayment[] | { data?: CashfreePayment[] }>(
    "GET",
    `/orders/${encodeURIComponent(orderId)}/payments`,
  );
  return Array.isArray(rows) ? rows : (rows.data ?? []);
}

// ---------------------------------------------------------------------------
// Refunds and fees (used by the event finance report)
// ---------------------------------------------------------------------------

export interface CashfreeRefund {
  refund_id: string;
  refund_amount: number;
  refund_status: "SUCCESS" | "PENDING" | "CANCELLED" | "ONHOLD" | string;
}

/** Refunds for an order. Cashfree answers 404 for an order that does not exist, which reads as none. */
export async function fetchCashfreeRefunds(orderId: string): Promise<CashfreeRefund[]> {
  try {
    const rows = await request<CashfreeRefund[] | { data?: CashfreeRefund[] }>(
      "GET",
      `/orders/${encodeURIComponent(orderId)}/refunds`,
    );
    return Array.isArray(rows) ? rows : (rows.data ?? []);
  } catch (err) {
    if (err instanceof CashfreeApiError && err.statusCode === 404) return [];
    throw err;
  }
}

/** Sum of the amounts Cashfree has actually refunded, in paise. Pending refunds are not counted. */
export function refundedPaise(refunds: CashfreeRefund[]): number {
  return refunds
    .filter((r) => r.refund_status === "SUCCESS")
    .reduce((sum, r) => sum + rupeesToPaise(Number(r.refund_amount) || 0), 0);
}

function numberAt(row: Record<string, unknown>, keys: string[]): number | null {
  for (const key of keys) {
    const value = row[key];
    if (typeof value === "number" && Number.isFinite(value)) return value;
    if (typeof value === "string" && value.trim() !== "" && Number.isFinite(Number(value))) return Number(value);
  }
  return null;
}

/**
 * The gateway fee and the tax on it for one order, in paise, from Cashfree's settlement record.
 * Cashfree only has this after the payment is settled (a day or two later), so a null here means
 * "not reported yet", never "free". Callers must treat null as incomplete.
 */
export async function fetchCashfreeOrderFees(orderId: string): Promise<{ feePaise: number; taxPaise: number } | null> {
  let raw: unknown;
  try {
    raw = await request<unknown>("GET", `/orders/${encodeURIComponent(orderId)}/settlements`);
  } catch (err) {
    if (err instanceof CashfreeApiError && err.statusCode === 404) return null;
    throw err;
  }
  const data = (raw ?? {}) as { data?: unknown };
  const rows = (Array.isArray(raw) ? raw : Array.isArray(data.data) ? data.data : [raw]) as Array<Record<string, unknown>>;

  let fee = 0;
  let tax = 0;
  let found = false;
  for (const row of rows) {
    if (!row || typeof row !== "object") continue;
    const charge = numberAt(row, ["service_charge", "settlement_charge"]);
    const chargeTax = numberAt(row, ["service_tax", "settlement_tax"]);
    if (charge === null && chargeTax === null) continue;
    found = true;
    fee += charge ?? 0;
    tax += chargeTax ?? 0;
  }
  return found ? { feePaise: rupeesToPaise(fee), taxPaise: rupeesToPaise(tax) } : null;
}

// ---------------------------------------------------------------------------
// Admin self-test
// ---------------------------------------------------------------------------

export interface CheckoutSelfTestResult {
  ok: boolean;
  /** "live" or "test", from the configured mode. The keys themselves are never returned. */
  keyMode: "live" | "test";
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
 * Proves the keys work against Cashfree without taking any money: creates an unpaid 1 rupee order,
 * reads it back and reports the mode. The order is never paid and simply expires.
 */
export async function runCheckoutSelfTest(): Promise<CheckoutSelfTestResult> {
  const keyConfigured = isCashfreeConfigured();
  const base: CheckoutSelfTestResult = {
    ok: false,
    keyMode: getCashfreeMode() === "production" ? "live" : "test",
    keyConfigured,
    webhookSecretConfigured: isWebhookSecretConfigured(),
    orderCreated: false,
    orderReadBack: false,
  };
  if (!keyConfigured) return { ...base, error: "Payment keys are not configured in this environment." };

  try {
    const orderId = `selftest_${Date.now()}`;
    const created = await createCashfreeOrder({
      orderId,
      amountPaise: 100,
      customer: { id: cashfreeCustomerId("selftest"), name: "Self Test", email: "selftest@example.com", phone: "9999999999" },
      returnUrl: "https://csc.logicintelligencetechnologies.in/events",
      notifyUrl: "https://csc.logicintelligencetechnologies.in/api/webhooks/cashfree",
      expiresAt: new Date(Date.now() + 30 * 60_000),
      tags: { purpose: "admin_checkout_self_test_never_paid" },
    });
    const readBack = await fetchCashfreeOrder(orderId);
    const matches =
      readBack.order_id === created.order_id &&
      Math.round(Number(readBack.order_amount) * 100) === 100 &&
      readBack.order_currency === "INR";
    return {
      ...base,
      ok: matches && base.webhookSecretConfigured,
      orderCreated: true,
      orderReadBack: matches,
      orderId: created.order_id,
      amountPaise: Math.round(Number(readBack.order_amount) * 100),
      currency: readBack.order_currency,
      status: readBack.order_status,
      error: matches ? undefined : "The order read back from the provider did not match.",
    };
  } catch (err) {
    return { ...base, error: err instanceof Error ? err.message : "The payment provider rejected the request." };
  }
}

// ---------------------------------------------------------------------------
// Webhook verification
// ---------------------------------------------------------------------------

/**
 * Verify a Cashfree webhook: base64(HMAC-SHA256(secret, timestamp + rawBody)) must equal the
 * x-webhook-signature header. The raw body must be used exactly as received.
 */
export function verifyWebhookSignature(rawBody: string, timestamp: string, signature: string): boolean {
  const secret = secretKey();
  if (!secret || !timestamp || !signature) return false;
  const expected = crypto.createHmac("sha256", secret).update(timestamp + rawBody).digest("base64");
  const a = Buffer.from(expected);
  const b = Buffer.from(signature);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export interface CashfreeWebhookPayload {
  type?: string;
  event_time?: string;
  data?: {
    order?: { order_id?: string; order_amount?: number; order_currency?: string };
    payment?: { cf_payment_id?: string | number; payment_status?: string; payment_amount?: number; payment_group?: string };
    test_object?: unknown;
  };
}

// ---------------------------------------------------------------------------
// Money helpers
// ---------------------------------------------------------------------------

/** Convert rupees to paise (smallest currency unit). */
export function rupeesToPaise(rupees: number): number {
  return Math.round(rupees * 100);
}

/** Convert paise to rupees. */
export function paiseToRupees(paise: number): number {
  return Math.round(paise) / 100;
}

/** Format an amount in paise as INR for display. */
export function formatINR(paise: number): string {
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  }).format(paiseToRupees(paise));
}
