/**
 * Mock end-to-end test of the Cashfree payment flow. No network and no real money:
 * the Cashfree API, the database and fulfilment are replaced with in-memory fakes, while the real
 * signature checks, webhook route, return route and settlement logic run unchanged.
 */
import crypto from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fakeAdmin, type Row, type Tables } from "./helpers/fake-admin";

vi.mock("server-only", () => ({}));

const SECRET = "cfsk_ma_test_unit_test_secret_value";
const ORDER_REF = "CSC-ORD-ABCDEF123456";

// ---- Fulfilment fake (the real one is a database function, see ticket-confirmation-db.test.ts) ---
const fulfill = vi.fn();
const queueTicketEmails = vi.fn();
vi.mock("@/lib/payments/fulfillment", () => ({ confirmPaidOrder: (...a: unknown[]) => fulfill(...a), queueTicketEmails: (...a: unknown[]) => queueTicketEmails(...a) }));
const teamAlert = vi.fn();
vi.mock("@/lib/services/team-alerts", () => ({ dispatchTeamWhatsAppAlert: async (...a: unknown[]) => teamAlert(...a) }));
vi.mock("@/lib/notifications/schedule", () => ({ scheduleNotificationDelivery: () => undefined }));

// ---- In-memory database ------------------------------------------------------------------------
const db: Tables = {};
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => fakeAdmin(db, { unique: { event_payment_evidence: "utr", cashfree_webhook_events: "event_id" } }) }));
vi.mock("@/lib/rate-limit", () => ({ distributedRateLimit: async () => ({ allowed: true }), clientIp: () => "127.0.0.1" }));

// ---- Fake Cashfree API -------------------------------------------------------------------------
interface FakeReply { status: number; json: unknown }
let cfOrder: Row;
let cfPayments: Row[];
let cfDown = false;
let cfRefunds: Row[] = [];
/** What Cashfree answers when an order is closed. */
let cfClosing = "TERMINATED";
const apiCalls: Array<{ method: string; path: string; body?: unknown }> = [];

const orderReply = (over: Row = {}): Row => ({
  cf_order_id: 5114910000,
  order_id: ORDER_REF,
  order_amount: 799,
  order_currency: "INR",
  order_status: "PAID",
  payment_session_id: "session_TEST_000001",
  ...over,
});
const paymentReply = (over: Row = {}): Row => ({
  cf_payment_id: 5114910000001,
  order_id: ORDER_REF,
  payment_status: "SUCCESS",
  payment_amount: 799,
  payment_currency: "INR",
  payment_group: "upi",
  payment_completion_time: "2026-12-05T10:15:30+05:30",
  bank_reference: "UPIREF123",
  ...over,
});

function route(method: string, path: string): FakeReply {
  if (method === "POST" && path === "/orders") {
    return { status: 200, json: orderReply({ order_status: "ACTIVE" }) };
  }
  if (method === "GET" && path === `/orders/${ORDER_REF}`) return { status: 200, json: cfOrder };
  if (method === "GET" && path === `/orders/${ORDER_REF}/payments`) return { status: 200, json: cfPayments };
  if (method === "GET" && path === `/orders/${ORDER_REF}/refunds`) return { status: 200, json: cfRefunds };
  if (method === "PATCH" && path.startsWith("/orders/")) return { status: 200, json: orderReply({ order_status: cfClosing }) };
  return { status: 404, json: { code: "order_not_found", message: "Order Reference Id does not exist" } };
}

vi.stubGlobal("fetch", async (url: string | URL, init?: RequestInit) => {
  if (cfDown) throw new Error("network down");
  const parsed = new URL(String(url));
  const method = init?.method ?? "GET";
  const path = parsed.pathname.replace(/^\/pg/, "");
  apiCalls.push({ method, path, body: init?.body ? JSON.parse(String(init.body)) : undefined });
  const reply = route(method, path);
  return new Response(JSON.stringify(reply.json), { status: reply.status, headers: { "content-type": "application/json" } });
});

// ---- Fixtures --------------------------------------------------------------------------------
const ORDER: Row = {
  id: "order-1",
  order_reference: ORDER_REF,
  event_id: "event-1",
  amount_paise: 79900,
  expected_account_suffix: "0000",
  payment_gateway: "cashfree",
  cashfree_order_id: "5114910000",
  cashfree_payment_session_id: "session_TEST_000001",
  full_name: "Priya Sharma",
  email: "priya@example.com",
  whatsapp: "+919876543210",
  attendee_count: 1,
  expires_at: "2099-12-06T10:00:00.000Z",
  created_at: new Date().toISOString(),
  status: "pending",
};

const webhookBody = (type = "PAYMENT_SUCCESS_WEBHOOK", orderId: string | undefined = ORDER_REF) =>
  JSON.stringify({
    type,
    event_time: "2026-12-05T10:15:31+05:30",
    data: { order: { order_id: orderId, order_amount: 799, order_currency: "INR" }, payment: { cf_payment_id: 5114910000001, payment_status: "SUCCESS" } },
  });
const sign = (body: string, timestamp: string, secret = SECRET) =>
  crypto.createHmac("sha256", secret).update(timestamp + body).digest("base64");

async function loadRoutes() {
  vi.resetModules();
  vi.stubEnv("CASHFREE_APP_ID", "TEST_APP_ID_UNIT");
  vi.stubEnv("CASHFREE_SECRET_KEY", SECRET);
  vi.stubEnv("CASHFREE_ENV", "sandbox");
  const webhook = await import("../src/app/api/webhooks/cashfree/route");
  const callback = await import("../src/app/api/payments/cashfree/callback/route");
  const { NextRequest } = await import("next/server");
  return { webhook, callback, NextRequest };
}

function webhookRequest(
  NextRequest: typeof import("next/server").NextRequest,
  body: string,
  opts: { signature?: string; timestamp?: string; idempotencyKey?: string } = {},
) {
  const timestamp = opts.timestamp ?? "1796445331000";
  return new NextRequest("http://localhost/api/webhooks/cashfree", {
    method: "POST",
    body,
    headers: {
      "x-webhook-signature": opts.signature ?? sign(body, timestamp),
      "x-webhook-timestamp": timestamp,
      ...(opts.idempotencyKey ? { "x-idempotency-key": opts.idempotencyKey } : {}),
      "content-type": "application/json",
    },
  });
}

beforeEach(() => {
  for (const k of Object.keys(db)) delete db[k];
  db.event_payment_orders = [{ ...ORDER }];
  cfOrder = orderReply();
  cfPayments = [paymentReply()];
  cfDown = false;
  cfRefunds = [];
  cfClosing = "TERMINATED";
  apiCalls.length = 0;
  fulfill.mockReset().mockResolvedValue({ ok: true });
  queueTicketEmails.mockReset();
  teamAlert.mockReset();
});

describe("Cashfree webhook", () => {
  it("settles a genuine paid order exactly once and records the event as processed", async () => {
    const { webhook, NextRequest } = await loadRoutes();
    const res = await webhook.POST(webhookRequest(NextRequest, webhookBody()));
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ ok: true });
    // Never trusts the webhook body alone: the order and its payments are re-read from Cashfree.
    expect(apiCalls.map((c) => c.path)).toEqual(expect.arrayContaining([`/orders/${ORDER_REF}`, `/orders/${ORDER_REF}/payments`]));
    expect(fulfill).toHaveBeenCalledTimes(1);
    expect(db.event_payment_evidence).toHaveLength(1);
    expect(db.event_payment_evidence[0]).toMatchObject({ utr: "CF5114910000001", amount_paise: 79900, currency: "INR", bank: "OTHER", auth_status: "authenticated" });
    expect(String(db.event_payment_evidence[0].transaction_info_raw)).toContain(ORDER_REF);
    expect(db.cashfree_webhook_events[0]).toMatchObject({ processed: true });
    expect(db.event_payment_orders[0]).toMatchObject({ cashfree_payment_id: "5114910000001", cashfree_payment_method: "upi" });
  });

  it("records the payment on the order before fulfilment, so the emailed receipt carries it", async () => {
    let seenAtFulfil: Row | undefined;
    fulfill.mockImplementation(async () => {
      seenAtFulfil = { ...db.event_payment_orders[0] };
      return { ok: true };
    });
    const { webhook, NextRequest } = await loadRoutes();
    await webhook.POST(webhookRequest(NextRequest, webhookBody()));
    expect(seenAtFulfil).toMatchObject({ cashfree_payment_id: "5114910000001", cashfree_payment_method: "upi" });
  });

  it("rejects a forged signature without touching the database", async () => {
    const { webhook, NextRequest } = await loadRoutes();
    const body = webhookBody();
    const res = await webhook.POST(webhookRequest(NextRequest, body, { signature: sign(body, "1796445331000", "attacker-secret") }));
    expect(res.status).toBe(400);
    expect(fulfill).not.toHaveBeenCalled();
    expect(db.cashfree_webhook_events ?? []).toHaveLength(0);
  });

  it("rejects a signature made over a different timestamp", async () => {
    const { webhook, NextRequest } = await loadRoutes();
    const body = webhookBody();
    const res = await webhook.POST(webhookRequest(NextRequest, body, { signature: sign(body, "111"), timestamp: "222" }));
    expect(res.status).toBe(400);
  });

  it("acknowledges a replayed notification without fulfilling twice", async () => {
    const { webhook, NextRequest } = await loadRoutes();
    const body = webhookBody();
    await webhook.POST(webhookRequest(NextRequest, body, { idempotencyKey: "evt_same" }));
    const second = await webhook.POST(webhookRequest(NextRequest, body, { idempotencyKey: "evt_same" }));
    expect(await second.json()).toMatchObject({ ok: true, duplicate: true });
    expect(fulfill).toHaveBeenCalledTimes(1);
  });

  it("keeps one evidence row when the same payment arrives under a new event id", async () => {
    const { webhook, NextRequest } = await loadRoutes();
    const body = webhookBody();
    await webhook.POST(webhookRequest(NextRequest, body, { idempotencyKey: "evt_a" }));
    await webhook.POST(webhookRequest(NextRequest, body, { idempotencyKey: "evt_b" }));
    expect(db.event_payment_evidence).toHaveLength(1);
  });

  it("refuses to fulfil when the paid amount differs from the order", async () => {
    cfPayments = [paymentReply({ payment_amount: 1 })];
    const { webhook, NextRequest } = await loadRoutes();
    const res = await webhook.POST(webhookRequest(NextRequest, webhookBody()));
    expect(res.status).toBe(200); // not retryable
    expect(await res.json()).toMatchObject({ ok: false });
    expect(fulfill).not.toHaveBeenCalled();
    expect(db.event_payment_orders[0].status).toBe("needs_review");
    expect(teamAlert).toHaveBeenCalledTimes(1);
  });

  it("refuses when the Cashfree order amount differs from ours", async () => {
    cfOrder = orderReply({ order_amount: 1 });
    cfPayments = [paymentReply({ payment_amount: 799 })];
    const { webhook, NextRequest } = await loadRoutes();
    await webhook.POST(webhookRequest(NextRequest, webhookBody()));
    expect(fulfill).not.toHaveBeenCalled();
  });

  it("refuses a payment in the wrong currency", async () => {
    cfPayments = [paymentReply({ payment_currency: "USD" })];
    const { webhook, NextRequest } = await loadRoutes();
    await webhook.POST(webhookRequest(NextRequest, webhookBody()));
    expect(fulfill).not.toHaveBeenCalled();
  });

  it("refuses an order whose id does not match", async () => {
    cfOrder = orderReply({ order_id: "SOMEONE_ELSES_ORDER" });
    const { webhook, NextRequest } = await loadRoutes();
    await webhook.POST(webhookRequest(NextRequest, webhookBody()));
    expect(fulfill).not.toHaveBeenCalled();
  });

  it("asks Cashfree to retry (500) while the order is not PAID yet", async () => {
    cfOrder = orderReply({ order_status: "ACTIVE" });
    const { webhook, NextRequest } = await loadRoutes();
    const res = await webhook.POST(webhookRequest(NextRequest, webhookBody()));
    expect(res.status).toBe(500);
    expect(fulfill).not.toHaveBeenCalled();
  });

  it("asks Cashfree to retry (500) while a payment is still pending", async () => {
    cfPayments = [paymentReply({ payment_status: "PENDING" })];
    const { webhook, NextRequest } = await loadRoutes();
    const res = await webhook.POST(webhookRequest(NextRequest, webhookBody()));
    expect(res.status).toBe(500);
    expect(fulfill).not.toHaveBeenCalled();
  });

  it("never settles a failed or abandoned payment", async () => {
    cfPayments = [paymentReply({ payment_status: "FAILED" }), paymentReply({ cf_payment_id: 2, payment_status: "USER_DROPPED" })];
    const { webhook, NextRequest } = await loadRoutes();
    const res = await webhook.POST(webhookRequest(NextRequest, webhookBody()));
    expect(res.status).toBe(200); // retrying would not change a failed payment
    expect(fulfill).not.toHaveBeenCalled();
  });

  it("retries (500) when the Cashfree API is briefly unreachable", async () => {
    cfDown = true;
    const { webhook, NextRequest } = await loadRoutes();
    const res = await webhook.POST(webhookRequest(NextRequest, webhookBody()));
    expect(res.status).toBe(500);
  });

  it("acknowledges payments that are not ours (for example dashboard test orders)", async () => {
    const { webhook, NextRequest } = await loadRoutes();
    const res = await webhook.POST(webhookRequest(NextRequest, webhookBody("PAYMENT_SUCCESS_WEBHOOK", "CSC-ORD-NOTOURS99999")));
    expect(await res.json()).toMatchObject({ ok: true, unmatched: true });
    expect(fulfill).not.toHaveBeenCalled();
  });

  it("ignores events that do not move money", async () => {
    const { webhook, NextRequest } = await loadRoutes();
    const res = await webhook.POST(webhookRequest(NextRequest, webhookBody("PAYMENT_FAILED_WEBHOOK")));
    expect(await res.json()).toMatchObject({ ok: true, ignored: "PAYMENT_FAILED_WEBHOOK" });
    expect(fulfill).not.toHaveBeenCalled();
  });

  it("acknowledges Cashfree's setup test ping, which carries no order", async () => {
    const { webhook, NextRequest } = await loadRoutes();
    const body = JSON.stringify({ type: "WEBHOOK", data: { test_object: { test_key: "test_value" } } });
    const res = await webhook.POST(webhookRequest(NextRequest, body));
    expect(res.status).toBe(200);
    expect(fulfill).not.toHaveBeenCalled();
  });

  it("tells the organisers when the money arrived but no ticket can be issued, once for each reason", async () => {
    fulfill.mockResolvedValue({ ok: false, error: "The event is full: 23 of 23 seats are taken and this booking needs 1.", refused: true });
    const { webhook, NextRequest } = await loadRoutes();
    const res = await webhook.POST(webhookRequest(NextRequest, webhookBody()));
    expect(res.status).toBe(200); // asking again would not free a seat
    expect(await res.json()).toMatchObject({ ok: false, error: expect.stringContaining("The event is full") });
    expect(db.cashfree_webhook_events[0]).toMatchObject({ processed: false, error_message: expect.stringContaining("The event is full") });
    expect(db.event_payment_orders[0].status).toBe("needs_review");
    expect(db.notifications).toMatchObject([{ template_key: "PaymentNeedsAttention", audience: "admin", payload: { reference: ORDER_REF, reviewNote: expect.stringContaining("The event is full") } }]);
    expect(teamAlert).toHaveBeenCalledTimes(1);

    await webhook.POST(webhookRequest(NextRequest, webhookBody(), { idempotencyKey: "again" }));
    expect(db.notifications).toHaveLength(1);
    expect(teamAlert).toHaveBeenCalledTimes(1);
  });

  it("asks Cashfree to report again (500) when the ticket could not be stored because of a short outage", async () => {
    fulfill.mockResolvedValue({ ok: false, error: "connection lost", refused: false });
    const { webhook, NextRequest } = await loadRoutes();
    expect((await webhook.POST(webhookRequest(NextRequest, webhookBody()))).status).toBe(500);
    expect(db.event_payment_orders[0].status).toBe("pending");
    expect(teamAlert).not.toHaveBeenCalled();
  });

  it("closes another open order of the same person, so nobody pays twice", async () => {
    db.event_payment_orders.push({ ...ORDER, id: "order-2", order_reference: "CSC-ORD-SECOND0000001" });
    db.event_payment_orders.push({ ...ORDER, id: "order-3", order_reference: "CSC-ORD-OTHERPERSON1", email: "somebody@example.com" });
    const { webhook, NextRequest } = await loadRoutes();
    await webhook.POST(webhookRequest(NextRequest, webhookBody()));
    expect(apiCalls.filter((call) => call.method === "PATCH")).toEqual([{ method: "PATCH", path: "/orders/CSC-ORD-SECOND0000001", body: { order_status: "TERMINATED" } }]);
    expect(db.event_payment_orders.map((order) => order.status)).toEqual(["pending", "cancelled", "pending"]);
  });

  it("returns 503 (so Cashfree retries) when the secret key is not configured", async () => {
    vi.resetModules();
    vi.stubEnv("CASHFREE_SECRET_KEY", "");
    const webhook = await import("../src/app/api/webhooks/cashfree/route");
    const { NextRequest } = await import("next/server");
    const res = await webhook.POST(webhookRequest(NextRequest, webhookBody()));
    expect(res.status).toBe(503);
  });
});

describe("Cashfree return page (browser comes back from checkout)", () => {
  const returnRequest = (NextRequest: typeof import("next/server").NextRequest, ref: string | null) =>
    new NextRequest(`http://localhost/api/payments/cashfree/callback${ref === null ? "" : `?ref=${ref}`}`);
  const where = (res: Response) => new URL(res.headers.get("location") ?? "http://x/").pathname + new URL(res.headers.get("location") ?? "http://x/").search;

  it("confirms the order after re-checking with Cashfree, then shows the success page", async () => {
    const { callback, NextRequest } = await loadRoutes();
    const res = await callback.GET(returnRequest(NextRequest, ORDER_REF));
    expect(res.status).toBe(303);
    expect(where(res)).toBe(`/pay/${ORDER_REF}?status=paid`);
    expect(fulfill).toHaveBeenCalledTimes(1);
  });

  it("does not trust the browser: no paid payment at Cashfree means no confirmation", async () => {
    cfOrder = orderReply({ order_status: "ACTIVE" });
    cfPayments = [];
    const { callback, NextRequest } = await loadRoutes();
    const res = await callback.GET(returnRequest(NextRequest, ORDER_REF));
    expect(where(res)).toBe(`/pay/${ORDER_REF}?status=failed`);
    expect(fulfill).not.toHaveBeenCalled();
  });

  it("shows 'confirming' while a payment is pending, since the webhook can still settle it", async () => {
    cfPayments = [paymentReply({ payment_status: "PENDING" })];
    cfOrder = orderReply({ order_status: "ACTIVE" });
    const { callback, NextRequest } = await loadRoutes();
    const res = await callback.GET(returnRequest(NextRequest, ORDER_REF));
    expect(where(res)).toBe(`/pay/${ORDER_REF}?status=processing`);
    expect(fulfill).not.toHaveBeenCalled();
  });

  it("sends a wrong-amount payment to manual review, never to success", async () => {
    cfPayments = [paymentReply({ payment_amount: 1 })];
    const { callback, NextRequest } = await loadRoutes();
    const res = await callback.GET(returnRequest(NextRequest, ORDER_REF));
    expect(where(res)).toBe(`/pay/${ORDER_REF}?status=review`);
    expect(fulfill).not.toHaveBeenCalled();
  });

  it("shows 'confirming' (not 'failed') when Cashfree cannot be reached", async () => {
    cfDown = true;
    const { callback, NextRequest } = await loadRoutes();
    const res = await callback.GET(returnRequest(NextRequest, ORDER_REF));
    expect(where(res)).toBe(`/pay/${ORDER_REF}?status=processing`);
  });

  it("sends an unrecognised reference to the events page", async () => {
    const { callback, NextRequest } = await loadRoutes();
    expect(where(await callback.GET(returnRequest(NextRequest, "not-a-reference")))).toBe("/events");
    expect(where(await callback.GET(returnRequest(NextRequest, null)))).toBe("/events");
  });

  it("treats an order that Cashfree does not know as not paid", async () => {
    db.event_payment_orders = [{ ...ORDER, order_reference: "CSC-ORD-UNKNOWN000001" }];
    const { callback, NextRequest } = await loadRoutes();
    expect(where(await callback.GET(returnRequest(NextRequest, "CSC-ORD-UNKNOWN000001")))).toBe("/pay/CSC-ORD-UNKNOWN000001?status=failed");
    expect(fulfill).not.toHaveBeenCalled();
  });
});

describe("Cashfree checkout session", () => {
  it("creates the Cashfree order once, with rupees, a return URL and a notify URL, and stores the session", async () => {
    db.event_payment_orders = [{ ...ORDER, payment_gateway: "upi_direct", cashfree_order_id: null, cashfree_payment_session_id: null }];
    vi.resetModules();
    vi.stubEnv("CASHFREE_APP_ID", "TEST_APP_ID_UNIT");
    vi.stubEnv("CASHFREE_SECRET_KEY", SECRET);
    vi.stubEnv("CASHFREE_ENV", "sandbox");
    const { ensureCashfreeCheckout } = await import("../src/lib/payments/cashfree-orders");
    const { createAdminClient } = await import("@/lib/supabase/admin");
    const session = await ensureCashfreeCheckout(createAdminClient() as never, db.event_payment_orders[0] as never);
    expect(session).toEqual({ paymentSessionId: "session_TEST_000001", cashfreeOrderId: "5114910000" });

    const create = apiCalls.find((c) => c.method === "POST" && c.path === "/orders");
    expect(create?.body).toMatchObject({
      order_id: ORDER_REF,
      order_amount: 799, // rupees, not paise
      order_currency: "INR",
      customer_details: { customer_name: "Priya Sharma", customer_email: "priya@example.com", customer_phone: "9876543210" },
    });
    const meta = (create?.body as { order_meta: { return_url: string; notify_url: string } }).order_meta;
    expect(meta.return_url).toContain(`/api/payments/cashfree/callback?ref=${ORDER_REF}`);
    expect(meta.notify_url).toContain("/api/webhooks/cashfree");
    expect(db.event_payment_orders[0]).toMatchObject({
      payment_gateway: "cashfree",
      cashfree_order_id: "5114910000",
      cashfree_payment_session_id: "session_TEST_000001",
    });
  });

  it("reuses a stored session instead of creating a second Cashfree order", async () => {
    vi.resetModules();
    vi.stubEnv("CASHFREE_APP_ID", "TEST_APP_ID_UNIT");
    vi.stubEnv("CASHFREE_SECRET_KEY", SECRET);
    const { ensureCashfreeCheckout } = await import("../src/lib/payments/cashfree-orders");
    const { createAdminClient } = await import("@/lib/supabase/admin");
    const session = await ensureCashfreeCheckout(createAdminClient() as never, db.event_payment_orders[0] as never);
    expect(session.paymentSessionId).toBe("session_TEST_000001");
    expect(apiCalls).toHaveLength(0);
  });
});

describe("closing an order", () => {
  const close = async () => {
    await loadRoutes();
    const { closeOrder } = await import("../src/lib/payments/cashfree-orders");
    const { createAdminClient } = await import("../src/lib/supabase/admin");
    return closeOrder(createAdminClient(), db.event_payment_orders[0] as never, "expired");
  };

  it("closes it here and at Cashfree", async () => {
    expect(await close()).toEqual({ paid: false });
    expect(db.event_payment_orders[0].status).toBe("expired");
    expect(apiCalls).toEqual([{ method: "PATCH", path: `/orders/${ORDER_REF}`, body: { order_status: "TERMINATED" } }]);
  });

  it("leaves it open when the money has just arrived, so that the ticket is issued", async () => {
    cfClosing = "PAID";
    expect(await close()).toEqual({ paid: true });
    expect(db.event_payment_orders[0].status).toBe("pending");
  });
});

describe("daily check of open Cashfree orders", () => {
  const run = async () => {
    await loadRoutes();
    const { recheckOpenCashfreeOrders } = await import("../src/lib/payments/cashfree-orders");
    const { createAdminClient } = await import("../src/lib/supabase/admin");
    db.payment_worker_state = [{ id: "primary" }];
    return recheckOpenCashfreeOrders(createAdminClient());
  };

  it("confirms a paid order whose notification never arrived", async () => {
    expect(await run()).toEqual({ ok: true, ordersChecked: 1, ordersMatched: 1, errors: [] });
    expect(fulfill).toHaveBeenCalledTimes(1);
    expect(db.payment_worker_state[0]).toMatchObject({ last_sync_status: "success", last_sync_matched_count: 1 });
  });

  it("leaves an unpaid order alone and does not call it an error", async () => {
    cfOrder = orderReply({ order_status: "ACTIVE" });
    cfPayments = [];
    expect(await run()).toEqual({ ok: true, ordersChecked: 1, ordersMatched: 0, errors: [] });
    expect(fulfill).not.toHaveBeenCalled();
  });

  it("does not issue a ticket for a payment that was refunded", async () => {
    cfRefunds = [{ refund_id: "r1", refund_status: "SUCCESS", refund_amount: 799 }];
    expect(await run()).toMatchObject({ ok: true, ordersMatched: 0 });
    expect(fulfill).not.toHaveBeenCalled();
    expect(db.event_payment_orders[0].status).toBe("cancelled");
  });

  it("skips confirmed orders and reports when Cashfree cannot be reached", async () => {
    db.event_payment_orders[0].status = "reconciled";
    expect((await run()).ordersChecked).toBe(0);
    db.event_payment_orders[0].status = "pending";
    cfDown = true;
    const down = await run();
    expect(down.ok).toBe(false);
    expect(db.payment_worker_state[0].last_sync_status).toBe("error");
  });
});
