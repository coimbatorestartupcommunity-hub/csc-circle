import { beforeEach, describe, expect, it, vi } from "vitest";

const create = vi.fn();
const fetchOrder = vi.fn();
vi.mock("server-only", () => ({}));
vi.mock("razorpay", () => ({
  default: class {
    orders = { create, fetch: fetchOrder };
  },
}));

async function load(env: Record<string, string | undefined>) {
  vi.resetModules();
  for (const k of ["RAZORPAY_KEY_ID", "RAZORPAY_KEY_SECRET", "RAZORPAY_WEBHOOK_SECRET", "Razorpay_Live_API_Key", "Razorpay_Live_Key_Secret", "Razorpay_Webhook_Secret"]) {
    delete process.env[k];
  }
  Object.assign(process.env, env);
  return import("../src/lib/payments/razorpay");
}

describe("checkout self-test", () => {
  beforeEach(() => {
    create.mockReset();
    fetchOrder.mockReset();
  });

  it("passes when the provider creates the order and it reads back correctly", async () => {
    create.mockResolvedValue({ id: "order_ABC", amount: 100, currency: "INR", status: "created" });
    fetchOrder.mockResolvedValue({ id: "order_ABC", amount: 100, currency: "INR", status: "created" });
    const { runCheckoutSelfTest } = await load({ RAZORPAY_KEY_ID: "rzp_live_abc", RAZORPAY_KEY_SECRET: "secret", RAZORPAY_WEBHOOK_SECRET: "whsec" });
    const r = await runCheckoutSelfTest();
    expect(r).toMatchObject({ ok: true, keyMode: "live", orderCreated: true, orderReadBack: true, webhookSecretConfigured: true, amountPaise: 100, currency: "INR" });
    expect(create).toHaveBeenCalledWith(expect.objectContaining({ amount: 100, currency: "INR" }));
  });

  it("never returns the key or secret", async () => {
    create.mockResolvedValue({ id: "order_ABC", amount: 100, currency: "INR", status: "created" });
    fetchOrder.mockResolvedValue({ id: "order_ABC", amount: 100, currency: "INR", status: "created" });
    const { runCheckoutSelfTest } = await load({ RAZORPAY_KEY_ID: "rzp_live_SUPERSECRETID", RAZORPAY_KEY_SECRET: "topsecretvalue", RAZORPAY_WEBHOOK_SECRET: "whsecvalue" });
    const json = JSON.stringify(await runCheckoutSelfTest());
    expect(json).not.toMatch(/SUPERSECRETID|topsecretvalue|whsecvalue/);
  });

  it("fails clearly when the webhook secret is missing", async () => {
    create.mockResolvedValue({ id: "order_ABC", amount: 100, currency: "INR", status: "created" });
    fetchOrder.mockResolvedValue({ id: "order_ABC", amount: 100, currency: "INR", status: "created" });
    const { runCheckoutSelfTest } = await load({ RAZORPAY_KEY_ID: "rzp_live_abc", RAZORPAY_KEY_SECRET: "secret" });
    const r = await runCheckoutSelfTest();
    expect(r.ok).toBe(false);
    expect(r.orderReadBack).toBe(true);
    expect(r.error).toMatch(/webhook secret is missing/i);
  });

  it("reports the provider's rejection instead of throwing", async () => {
    create.mockRejectedValue({ error: { description: "Authentication failed" }, statusCode: 401 });
    const { runCheckoutSelfTest } = await load({ RAZORPAY_KEY_ID: "rzp_live_abc", RAZORPAY_KEY_SECRET: "wrong", RAZORPAY_WEBHOOK_SECRET: "w" });
    const r = await runCheckoutSelfTest();
    expect(r).toMatchObject({ ok: false, orderCreated: false, error: "Authentication failed" });
  });

  it("detects a mismatched read-back", async () => {
    create.mockResolvedValue({ id: "order_ABC", amount: 100, currency: "INR", status: "created" });
    fetchOrder.mockResolvedValue({ id: "order_ABC", amount: 500, currency: "INR", status: "created" });
    const { runCheckoutSelfTest } = await load({ RAZORPAY_KEY_ID: "rzp_live_abc", RAZORPAY_KEY_SECRET: "s", RAZORPAY_WEBHOOK_SECRET: "w" });
    const r = await runCheckoutSelfTest();
    expect(r.ok).toBe(false);
    expect(r.orderReadBack).toBe(false);
  });

  it("explains when no keys are configured", async () => {
    const { runCheckoutSelfTest } = await load({});
    const r = await runCheckoutSelfTest();
    expect(r).toMatchObject({ ok: false, keyConfigured: false });
    expect(create).not.toHaveBeenCalled();
  });
});
