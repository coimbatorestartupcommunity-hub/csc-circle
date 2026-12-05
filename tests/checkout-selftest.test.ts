import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

type Reply = { status: number; json: unknown };
let createReply: Reply;
let readReply: Reply;
const sent: Array<{ method: string; path: string; headers: Record<string, string>; body?: Record<string, unknown> }> = [];

vi.stubGlobal("fetch", async (url: string | URL, init?: RequestInit) => {
  const u = new URL(String(url));
  const method = init?.method ?? "GET";
  sent.push({
    method,
    path: u.pathname.replace(/^\/pg/, ""),
    headers: init?.headers as Record<string, string>,
    body: init?.body ? JSON.parse(String(init.body)) : undefined,
  });
  const reply = method === "POST" ? createReply : readReply;
  return new Response(JSON.stringify(reply.json), { status: reply.status });
});

const order = (over: Record<string, unknown> = {}) => ({
  cf_order_id: 1,
  order_id: "selftest_1",
  order_amount: 1,
  order_currency: "INR",
  order_status: "ACTIVE",
  payment_session_id: "session_x",
  ...over,
});

async function load(env: Record<string, string | undefined>) {
  vi.resetModules();
  for (const k of ["CASHFREE_APP_ID", "CASHFREE_SECRET_KEY", "CASHFREE_ENV"]) delete process.env[k];
  Object.assign(process.env, env);
  return import("../src/lib/payments/cashfree");
}

const sharedFetch = async (url: string | URL, init?: RequestInit) => {
  const u = new URL(String(url));
  const method = init?.method ?? "GET";
  sent.push({
    method,
    path: u.pathname.replace(/^\/pg/, ""),
    headers: init?.headers as Record<string, string>,
    body: init?.body ? JSON.parse(String(init.body)) : undefined,
  });
  const reply = method === "POST" ? createReply : readReply;
  return new Response(JSON.stringify(reply.json), { status: reply.status });
};

describe("checkout self-test", () => {
  beforeEach(() => {
    vi.stubGlobal("fetch", sharedFetch);
    sent.length = 0;
    createReply = { status: 200, json: order() };
    readReply = { status: 200, json: order() };
  });

  it("passes when the provider creates the order and it reads back correctly", async () => {
    // The order id is generated per run, so the fake echoes whatever was asked for.
    const echo = vi.fn();
    vi.stubGlobal("fetch", async (url: string | URL, init?: RequestInit) => {
      const u = new URL(String(url));
      const method = init?.method ?? "GET";
      echo(method, u.pathname);
      if (method === "POST") {
        const body = JSON.parse(String(init?.body));
        return new Response(JSON.stringify(order({ order_id: body.order_id })));
      }
      return new Response(JSON.stringify(order({ order_id: decodeURIComponent(u.pathname.split("/").pop() ?? "") })));
    });
    const { runCheckoutSelfTest } = await load({ CASHFREE_APP_ID: "app_id", CASHFREE_SECRET_KEY: "cfsk_ma_prod_abc_def", CASHFREE_ENV: "production" });
    const r = await runCheckoutSelfTest();
    expect(r).toMatchObject({ ok: true, keyMode: "live", orderCreated: true, orderReadBack: true, webhookSecretConfigured: true, amountPaise: 100, currency: "INR" });
  });

  it("creates the order in rupees (1 rupee, not 100) and sends the keys as headers, never in the body", async () => {
    vi.stubGlobal("fetch", async (url: string | URL, init?: RequestInit) => {
      const u = new URL(String(url));
      const method = init?.method ?? "GET";
      sent.push({ method, path: u.pathname, headers: init?.headers as Record<string, string>, body: init?.body ? JSON.parse(String(init.body)) : undefined });
      if (method === "POST") return new Response(JSON.stringify(order({ order_id: JSON.parse(String(init?.body)).order_id })));
      return new Response(JSON.stringify(order({ order_id: decodeURIComponent(u.pathname.split("/").pop() ?? "") })));
    });
    const { runCheckoutSelfTest } = await load({ CASHFREE_APP_ID: "app_id_123", CASHFREE_SECRET_KEY: "secret_456", CASHFREE_ENV: "sandbox" });
    await runCheckoutSelfTest();
    const create = sent.find((s) => s.method === "POST");
    expect(create?.path).toBe("/pg/orders");
    expect(create?.body).toMatchObject({ order_amount: 1, order_currency: "INR" });
    expect(create?.headers).toMatchObject({ "x-client-id": "app_id_123", "x-client-secret": "secret_456" });
    expect(JSON.stringify(create?.body)).not.toMatch(/secret_456|app_id_123/);
  });

  it("never returns the app id or secret", async () => {
    const { runCheckoutSelfTest } = await load({ CASHFREE_APP_ID: "SUPERSECRETAPPID", CASHFREE_SECRET_KEY: "topsecretvalue", CASHFREE_ENV: "sandbox" });
    const json = JSON.stringify(await runCheckoutSelfTest());
    expect(json).not.toMatch(/SUPERSECRETAPPID|topsecretvalue/);
  });

  it("reports the provider's rejection instead of throwing", async () => {
    createReply = { status: 401, json: { message: "authentication Failed", code: "request_failed", type: "authentication_error" } };
    const { runCheckoutSelfTest } = await load({ CASHFREE_APP_ID: "app_id", CASHFREE_SECRET_KEY: "wrong", CASHFREE_ENV: "sandbox" });
    const r = await runCheckoutSelfTest();
    expect(r).toMatchObject({ ok: false, orderCreated: false, error: "authentication Failed" });
  });

  it("detects a mismatched read-back", async () => {
    vi.stubGlobal("fetch", async (url: string | URL, init?: RequestInit) => {
      const u = new URL(String(url));
      if ((init?.method ?? "GET") === "POST") return new Response(JSON.stringify(order({ order_id: JSON.parse(String(init?.body)).order_id })));
      return new Response(JSON.stringify(order({ order_id: decodeURIComponent(u.pathname.split("/").pop() ?? ""), order_amount: 5 })));
    });
    const { runCheckoutSelfTest } = await load({ CASHFREE_APP_ID: "app_id", CASHFREE_SECRET_KEY: "s", CASHFREE_ENV: "sandbox" });
    const r = await runCheckoutSelfTest();
    expect(r.ok).toBe(false);
    expect(r.orderReadBack).toBe(false);
  });

  it("explains when no keys are configured, without calling the provider", async () => {
    const { runCheckoutSelfTest } = await load({});
    const r = await runCheckoutSelfTest();
    expect(r).toMatchObject({ ok: false, keyConfigured: false });
    expect(sent).toHaveLength(0);
  });
});

describe("Cashfree helpers", () => {
  it("reads the mode from CASHFREE_ENV, then from the secret key, and falls back to the safe sandbox", async () => {
    expect((await load({ CASHFREE_APP_ID: "a", CASHFREE_SECRET_KEY: "cfsk_ma_prod_x_y", CASHFREE_ENV: "sandbox" })).getCashfreeMode()).toBe("sandbox");
    expect((await load({ CASHFREE_APP_ID: "a", CASHFREE_SECRET_KEY: "cfsk_ma_prod_x_y" })).getCashfreeMode()).toBe("production");
    expect((await load({ CASHFREE_APP_ID: "a", CASHFREE_SECRET_KEY: "cfsk_ma_test_x_y" })).getCashfreeMode()).toBe("sandbox");
    expect((await load({})).getCashfreeMode()).toBe("sandbox");
  });

  it("normalises phone numbers to what Cashfree accepts", async () => {
    const { cashfreePhone } = await load({});
    expect(cashfreePhone("+91 98765 43210")).toBe("9876543210");
    expect(cashfreePhone("919876543210")).toBe("9876543210");
    expect(cashfreePhone("09876543210")).toBe("9876543210");
    expect(cashfreePhone("+14155550123")).toBe("+14155550123");
  });

  it("makes a stable customer id from letters, digits and underscore only", async () => {
    const { cashfreeCustomerId } = await load({});
    const id = cashfreeCustomerId("Priya@Example.com ");
    expect(id).toMatch(/^csc_[0-9a-f]{24}$/);
    expect(cashfreeCustomerId("priya@example.com")).toBe(id);
  });

  it("converts between rupees and paise without float drift", async () => {
    const { rupeesToPaise, paiseToRupees, formatINR } = await load({});
    expect(rupeesToPaise(799)).toBe(79900);
    expect(rupeesToPaise(0.1 + 0.2)).toBe(30);
    expect(paiseToRupees(79900)).toBe(799);
    expect(formatINR(79900)).toMatch(/799/);
  });

  it("verifies a webhook signature over timestamp + raw body, and nothing else", async () => {
    const crypto = await import("node:crypto");
    const { verifyWebhookSignature } = await load({ CASHFREE_APP_ID: "a", CASHFREE_SECRET_KEY: "the_secret" });
    const body = '{"type":"PAYMENT_SUCCESS_WEBHOOK"}';
    const good = crypto.createHmac("sha256", "the_secret").update("123" + body).digest("base64");
    expect(verifyWebhookSignature(body, "123", good)).toBe(true);
    expect(verifyWebhookSignature(body + " ", "123", good)).toBe(false); // body changed
    expect(verifyWebhookSignature(body, "124", good)).toBe(false); // timestamp changed
    expect(verifyWebhookSignature(body, "123", "")).toBe(false);
    expect(verifyWebhookSignature(body, "", good)).toBe(false);
  });
});

describe("refund and fee lookups", () => {
  beforeEach(() => {
    vi.stubGlobal("fetch", sharedFetch);
    sent.length = 0;
  });

  it("counts only refunds that actually succeeded", async () => {
    const { refundedPaise } = await load({});
    expect(refundedPaise([
      { refund_id: "a", refund_amount: 799, refund_status: "SUCCESS" },
      { refund_id: "b", refund_amount: 799, refund_status: "PENDING" },
      { refund_id: "c", refund_amount: 100.5, refund_status: "SUCCESS" },
    ])).toBe(89_950); // 799 + 100.50 rupees
  });

  it("reads the fee and its tax from the settlement record, and says null when none is reported yet", async () => {
    const { fetchCashfreeOrderFees } = await load({ CASHFREE_APP_ID: "a", CASHFREE_SECRET_KEY: "s", CASHFREE_ENV: "sandbox" });
    readReply = { status: 200, json: [{ service_charge: 15.82, service_tax: 2.85 }] };
    expect(await fetchCashfreeOrderFees("ORD-1")).toEqual({ feePaise: 1582, taxPaise: 285 });
    readReply = { status: 200, json: [{ settlement_amount: 780 }] };
    expect(await fetchCashfreeOrderFees("ORD-1")).toBeNull();
    readReply = { status: 404, json: { code: "order_not_found", message: "none" } };
    expect(await fetchCashfreeOrderFees("ORD-1")).toBeNull();
  });
});
