/**
 * Mock end-to-end test of the Razorpay payment flow. No network and no real money:
 * the Razorpay SDK, the database and fulfilment are replaced with in-memory fakes, while the real
 * signature checks, webhook route, verify route and settlement logic run unchanged.
 */
import crypto from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const KEY_SECRET = "test_key_secret_for_unit_tests_only";
const WEBHOOK_SECRET = "test_webhook_secret_for_unit_tests";

// ---- Razorpay SDK fake -----------------------------------------------------------------------
const paymentsFetch = vi.fn();
vi.mock("razorpay", () => ({
  default: class {
    payments = { fetch: paymentsFetch };
    orders = { create: vi.fn(), fetch: vi.fn() };
    paymentLink = { create: vi.fn(), fetch: vi.fn() };
  },
}));

// ---- Fulfilment fake (the real one is a DB RPC covered by the database tests) ----------------
const fulfill = vi.fn();
vi.mock("../src/lib/payments/reconciler", () => ({ fulfillConfirmedPayment: (...a: unknown[]) => fulfill(...a) }));

// ---- In-memory database ------------------------------------------------------------------------
type Row = Record<string, unknown>;
const db: Record<string, Row[]> = {};
const UNIQUE: Record<string, string> = { event_payment_evidence: "utr", razorpay_webhook_events: "event_id" };

class Query {
  private filters: Array<[string, unknown]> = [];
  private mode: "select" | "insert" | "update" = "select";
  private payload: Row = {};
  constructor(private table: string) {}
  select() { return this; }
  insert(row: Row) { this.mode = "insert"; this.payload = row; return this; }
  update(patch: Row) { this.mode = "update"; this.payload = patch; return this; }
  eq(col: string, val: unknown) { this.filters.push([col, val]); return this; }
  private rows() { return (db[this.table] ??= []).filter((r) => this.filters.every(([c, v]) => r[c] === v)); }
  private run(): { data: Row | null; error: { code?: string; message: string } | null } {
    if (this.mode === "insert") {
      const key = UNIQUE[this.table];
      const rows = (db[this.table] ??= []);
      if (key && rows.some((r) => r[key] === this.payload[key])) return { data: null, error: { code: "23505", message: "duplicate" } };
      const row = { id: `${this.table}-${rows.length + 1}`, ...this.payload };
      rows.push(row);
      return { data: row, error: null };
    }
    if (this.mode === "update") {
      for (const r of this.rows()) Object.assign(r, this.payload);
      return { data: null, error: null };
    }
    return { data: this.rows()[0] ?? null, error: null };
  }
  single() { return Promise.resolve(this.run()); }
  maybeSingle() { return Promise.resolve(this.run()); }
  then(resolve: (v: unknown) => unknown) { return resolve(this.run()); }
}
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ from: (t: string) => new Query(t) }) }));
vi.mock("@/lib/rate-limit", () => ({ distributedRateLimit: async () => ({ allowed: true }), clientIp: () => "127.0.0.1" }));

// ---- Fixtures --------------------------------------------------------------------------------
const ORDER = {
  id: "order-1",
  order_reference: "CSC-ORD-ABCDEF123456",
  event_id: "event-1",
  amount_paise: 79900,
  expected_account_suffix: "0000",
  razorpay_order_id: "order_TEST000001",
  full_name: "Priya Sharma",
  email: "priya@example.com",
  whatsapp: "+919876543210",
  status: "pending",
};
const payment = (over: Row = {}) => ({
  id: "pay_TEST000001", status: "captured", currency: "INR", amount: 79900, method: "upi",
  order_id: "order_TEST000001", created_at: 1_800_000_000, ...over,
});
const webhookBody = (event = "payment.captured", p: Row = payment()) =>
  JSON.stringify({ event, payload: { payment: { entity: p } } });
const sign = (body: string, secret = WEBHOOK_SECRET) => crypto.createHmac("sha256", secret).update(body).digest("hex");

async function loadRoutes() {
  vi.resetModules();
  vi.stubEnv("RAZORPAY_KEY_ID", "rzp_test_unit");
  vi.stubEnv("RAZORPAY_KEY_SECRET", KEY_SECRET);
  vi.stubEnv("RAZORPAY_WEBHOOK_SECRET", WEBHOOK_SECRET);
  const webhook = await import("../src/app/api/webhooks/razorpay/route");
  const verify = await import("../src/app/api/payments/razorpay/verify/route");
  const { NextRequest } = await import("next/server");
  return { webhook, verify, NextRequest };
}

function webhookRequest(NextRequest: typeof import("next/server").NextRequest, body: string, signature: string, eventId = "evt_1") {
  return new NextRequest("http://localhost/api/webhooks/razorpay", {
    method: "POST", body,
    headers: { "x-razorpay-signature": signature, "x-razorpay-event-id": eventId, "content-type": "application/json" },
  });
}

beforeEach(() => {
  for (const k of Object.keys(db)) delete db[k];
  db.event_payment_orders = [{ ...ORDER }];
  paymentsFetch.mockReset().mockResolvedValue(payment());
  fulfill.mockReset().mockResolvedValue({ ok: true });
});

describe("Razorpay webhook", () => {
  it("settles a genuine captured payment exactly once and records the event as processed", async () => {
    const { webhook, NextRequest } = await loadRoutes();
    const body = webhookBody();
    const res = await webhook.POST(webhookRequest(NextRequest, body, sign(body)));
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ ok: true });
    expect(paymentsFetch).toHaveBeenCalledWith("pay_TEST000001"); // never trusts the webhook body alone
    expect(fulfill).toHaveBeenCalledTimes(1);
    expect(db.event_payment_evidence).toHaveLength(1);
    expect(db.event_payment_evidence[0]).toMatchObject({ utr: "pay_TEST000001", amount_paise: 79900, currency: "INR" });
    expect(String(db.event_payment_evidence[0].transaction_info_raw)).toContain(ORDER.order_reference);
    expect(db.razorpay_webhook_events[0]).toMatchObject({ processed: true });
    expect(db.event_payment_orders[0]).toMatchObject({ razorpay_payment_id: "pay_TEST000001", razorpay_payment_method: "upi" });
  });

  it("rejects a forged signature without touching the database", async () => {
    const { webhook, NextRequest } = await loadRoutes();
    const body = webhookBody();
    const res = await webhook.POST(webhookRequest(NextRequest, body, sign(body, "attacker-secret")));
    expect(res.status).toBe(400);
    expect(fulfill).not.toHaveBeenCalled();
    expect(db.razorpay_webhook_events ?? []).toHaveLength(0);
  });

  it("acknowledges a replayed event without fulfilling twice", async () => {
    const { webhook, NextRequest } = await loadRoutes();
    const body = webhookBody();
    await webhook.POST(webhookRequest(NextRequest, body, sign(body), "evt_same"));
    const second = await webhook.POST(webhookRequest(NextRequest, body, sign(body), "evt_same"));
    expect(await second.json()).toMatchObject({ ok: true, duplicate: true });
    expect(fulfill).toHaveBeenCalledTimes(1);
  });

  it("keeps one evidence row when Razorpay sends the same payment under a new event id", async () => {
    const { webhook, NextRequest } = await loadRoutes();
    const body = webhookBody();
    await webhook.POST(webhookRequest(NextRequest, body, sign(body), "evt_a"));
    await webhook.POST(webhookRequest(NextRequest, body, sign(body), "evt_b"));
    expect(db.event_payment_evidence).toHaveLength(1);
  });

  it("refuses to fulfil when the paid amount differs from the order", async () => {
    paymentsFetch.mockResolvedValue(payment({ amount: 100 }));
    const { webhook, NextRequest } = await loadRoutes();
    const body = webhookBody();
    const res = await webhook.POST(webhookRequest(NextRequest, body, sign(body)));
    expect(res.status).toBe(200); // not retryable
    expect(await res.json()).toMatchObject({ ok: false });
    expect(fulfill).not.toHaveBeenCalled();
  });

  it("refuses a payment in the wrong currency", async () => {
    paymentsFetch.mockResolvedValue(payment({ currency: "USD" }));
    const { webhook, NextRequest } = await loadRoutes();
    const body = webhookBody();
    await webhook.POST(webhookRequest(NextRequest, body, sign(body)));
    expect(fulfill).not.toHaveBeenCalled();
  });

  it("refuses a payment that belongs to a different Razorpay order", async () => {
    paymentsFetch.mockResolvedValue(payment({ order_id: "order_SOMEONE_ELSE" }));
    const { webhook, NextRequest } = await loadRoutes();
    const body = webhookBody("payment.captured", payment({ order_id: "order_TEST000001" }));
    await webhook.POST(webhookRequest(NextRequest, body, sign(body)));
    expect(fulfill).not.toHaveBeenCalled();
  });

  it("asks Razorpay to retry (500) while a payment is only authorised", async () => {
    paymentsFetch.mockResolvedValue(payment({ status: "authorized" }));
    const { webhook, NextRequest } = await loadRoutes();
    const body = webhookBody();
    const res = await webhook.POST(webhookRequest(NextRequest, body, sign(body)));
    expect(res.status).toBe(500);
    expect(fulfill).not.toHaveBeenCalled();
  });

  it("never settles a failed payment", async () => {
    paymentsFetch.mockResolvedValue(payment({ status: "failed" }));
    const { webhook, NextRequest } = await loadRoutes();
    const body = webhookBody();
    await webhook.POST(webhookRequest(NextRequest, body, sign(body)));
    expect(fulfill).not.toHaveBeenCalled();
  });

  it("retries (500) when the Razorpay API is briefly unreachable", async () => {
    paymentsFetch.mockRejectedValue(new Error("network down"));
    const { webhook, NextRequest } = await loadRoutes();
    const body = webhookBody();
    const res = await webhook.POST(webhookRequest(NextRequest, body, sign(body)));
    expect(res.status).toBe(500);
  });

  it("acknowledges payments that are not ours (e.g. dashboard test orders)", async () => {
    const { webhook, NextRequest } = await loadRoutes();
    const body = webhookBody("payment.captured", payment({ order_id: "order_NOT_OURS" }));
    const res = await webhook.POST(webhookRequest(NextRequest, body, sign(body)));
    expect(await res.json()).toMatchObject({ ok: true, unmatched: true });
    expect(fulfill).not.toHaveBeenCalled();
  });

  it("ignores events that do not move money", async () => {
    const { webhook, NextRequest } = await loadRoutes();
    const body = webhookBody("payment.failed");
    const res = await webhook.POST(webhookRequest(NextRequest, body, sign(body)));
    expect(await res.json()).toMatchObject({ ok: true, ignored: "payment.failed" });
    expect(fulfill).not.toHaveBeenCalled();
  });

  it("surfaces a fulfilment failure for a human instead of losing it", async () => {
    fulfill.mockResolvedValue({ ok: false, error: "Event is full" });
    const { webhook, NextRequest } = await loadRoutes();
    const body = webhookBody();
    const res = await webhook.POST(webhookRequest(NextRequest, body, sign(body)));
    expect(res.status).toBe(200); // do not retry forever
    expect(await res.json()).toMatchObject({ ok: false, error: "Event is full" });
    expect(db.razorpay_webhook_events[0]).toMatchObject({ processed: false, error_message: "Event is full" });
  });

  it("returns 503 (so Razorpay retries) when the webhook secret is not configured", async () => {
    vi.resetModules();
    vi.stubEnv("RAZORPAY_WEBHOOK_SECRET", "");
    vi.stubEnv("Razorpay_Webhook_Secret", "");
    const webhook = await import("../src/app/api/webhooks/razorpay/route");
    const { NextRequest } = await import("next/server");
    const body = webhookBody();
    const res = await webhook.POST(webhookRequest(NextRequest, body, sign(body)));
    expect(res.status).toBe(503);
  });
});

describe("Razorpay checkout verification (browser callback)", () => {
  const verifyRequest = (NextRequest: typeof import("next/server").NextRequest, payload: Row) =>
    new NextRequest("http://localhost/api/payments/razorpay/verify", {
      method: "POST", body: JSON.stringify(payload), headers: { "content-type": "application/json" },
    });
  const goodSignature = (orderId: string, paymentId: string) =>
    crypto.createHmac("sha256", KEY_SECRET).update(`${orderId}|${paymentId}`).digest("hex");

  it("confirms the order when the signature is valid and the payment is captured", async () => {
    const { verify, NextRequest } = await loadRoutes();
    const res = await verify.POST(verifyRequest(NextRequest, {
      razorpay_order_id: "order_TEST000001", razorpay_payment_id: "pay_TEST000001",
      razorpay_signature: goodSignature("order_TEST000001", "pay_TEST000001"),
    }));
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ ok: true, orderReference: ORDER.order_reference });
    expect(fulfill).toHaveBeenCalledTimes(1);
  });

  it("rejects a tampered signature", async () => {
    const { verify, NextRequest } = await loadRoutes();
    const res = await verify.POST(verifyRequest(NextRequest, {
      razorpay_order_id: "order_TEST000001", razorpay_payment_id: "pay_TEST000001",
      razorpay_signature: "f".repeat(64),
    }));
    expect(res.status).toBe(400);
    expect(fulfill).not.toHaveBeenCalled();
    expect(paymentsFetch).not.toHaveBeenCalled();
  });

  it("rejects malformed bodies", async () => {
    const { verify, NextRequest } = await loadRoutes();
    const res = await verify.POST(verifyRequest(NextRequest, { razorpay_order_id: "x" }));
    expect(res.status).toBe(422);
  });

  it("rejects a cross-site request", async () => {
    const { verify, NextRequest } = await loadRoutes();
    const req = new NextRequest("http://localhost/api/payments/razorpay/verify", {
      method: "POST", body: "{}", headers: { origin: "https://evil.example", "content-type": "application/json" },
    });
    expect((await verify.POST(req)).status).toBe(403);
  });

  it("tells the browser the payment is still confirming (202) when Razorpay is slow", async () => {
    paymentsFetch.mockRejectedValue(new Error("timeout"));
    const { verify, NextRequest } = await loadRoutes();
    const res = await verify.POST(verifyRequest(NextRequest, {
      razorpay_order_id: "order_TEST000001", razorpay_payment_id: "pay_TEST000001",
      razorpay_signature: goodSignature("order_TEST000001", "pay_TEST000001"),
    }));
    expect(res.status).toBe(202);
  });

  it("returns 404 for an order we never created", async () => {
    const { verify, NextRequest } = await loadRoutes();
    const res = await verify.POST(verifyRequest(NextRequest, {
      razorpay_order_id: "order_UNKNOWN0001", razorpay_payment_id: "pay_TEST000001",
      razorpay_signature: goodSignature("order_UNKNOWN0001", "pay_TEST000001"),
    }));
    expect(res.status).toBe(404);
  });
});
