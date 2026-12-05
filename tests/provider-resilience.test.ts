import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const fetchMock = vi.fn();
vi.stubGlobal("fetch", (...args: unknown[]) => fetchMock(...args));

const ok = (json: unknown) => new Response(JSON.stringify(json), { status: 200 });
const fail = (status: number, json: unknown = {}) => new Response(JSON.stringify(json), { status });

async function load() {
  vi.resetModules(); // fresh circuit breaker registry for every test
  process.env.CASHFREE_APP_ID = "app_id";
  process.env.CASHFREE_SECRET_KEY = "secret";
  process.env.CASHFREE_ENV = "sandbox";
  return import("../src/lib/payments/cashfree");
}

const input = (ref: string) => ({
  orderId: ref,
  amountPaise: 100,
  customer: { id: "csc_1", name: "A", email: "a@example.com", phone: "9999999999" },
  returnUrl: "https://example.com/r",
  notifyUrl: "https://example.com/n",
  expiresAt: new Date(Date.now() + 3_600_000),
});

describe("circuit breaker: timeouts and error classes", () => {
  it("times out an action that ignores the AbortSignal", async () => {
    vi.useFakeTimers();
    vi.resetModules();
    const { withCircuitBreaker, CircuitBreakerTimeoutError } = await import("../src/lib/circuit-breaker");
    const hung = withCircuitBreaker("hung-sdk", () => new Promise<string>(() => undefined), undefined, { timeoutMs: 1_000 });
    const assertion = expect(hung).rejects.toBeInstanceOf(CircuitBreakerTimeoutError);
    await vi.advanceTimersByTimeAsync(1_001);
    await assertion;
    vi.useRealTimers();
  });

  it("does not open for errors that shouldTrip rejects, and does for the ones it accepts", async () => {
    vi.resetModules();
    const { withCircuitBreaker, getAllCircuitBreakers } = await import("../src/lib/circuit-breaker");
    const options = { failureThreshold: 2, shouldTrip: (e: unknown) => (e as { code?: number }).code !== 400 };
    for (let i = 0; i < 5; i++) await withCircuitBreaker("svc", async () => { throw { code: 400 }; }, undefined, options).catch(() => undefined);
    expect(getAllCircuitBreakers().svc.state).toBe("CLOSED");
    for (let i = 0; i < 2; i++) await withCircuitBreaker("svc", async () => { throw { code: 500 }; }, undefined, options).catch(() => undefined);
    expect(getAllCircuitBreakers().svc.state).toBe("OPEN");
  });
});

/** Resolves with whatever the promise rejected with. */
const failure = (promise: Promise<unknown>) => promise.then(() => undefined, (error: unknown) => error);

describe("Cashfree calls: time limit and breaker", () => {
  // Block bodies on purpose: a hook that returns a function is treated as a cleanup callback and called.
  beforeEach(() => {
    fetchMock.mockReset();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("gives up on a hung provider after 12 seconds with a friendly error", async () => {
    fetchMock.mockImplementation(() => new Promise(() => undefined));
    const { createCashfreeOrder, PaymentProviderUnavailableError } = await load();
    vi.useFakeTimers(); // after the import: loading a module while timers are faked can hang
    const call = createCashfreeOrder(input("r1"));
    const assertion = expect(call).rejects.toBeInstanceOf(PaymentProviderUnavailableError);
    await vi.advanceTimersByTimeAsync(12_001);
    await assertion;
  });

  it("opens after 5 provider failures and then fails instantly without calling the provider", async () => {
    fetchMock.mockImplementation(async () => fail(502, { message: "bad gateway" }));
    const { createCashfreeOrder, PaymentProviderUnavailableError } = await load();
    for (let i = 0; i < 5; i++) expect(await failure(createCashfreeOrder(input(`r${i}`)))).toMatchObject({ statusCode: 502 });
    expect(fetchMock).toHaveBeenCalledTimes(5);
    expect(await failure(createCashfreeOrder(input("r6")))).toBeInstanceOf(PaymentProviderUnavailableError);
    expect(fetchMock).toHaveBeenCalledTimes(5); // the sixth call never reached the provider
  });

  it("does not open for a 4xx answer (the provider is fine, the request was wrong)", async () => {
    fetchMock.mockImplementation(async () => fail(400, { message: "bad amount", code: "order_amount_invalid" }));
    const { createCashfreeOrder } = await load();
    for (let i = 0; i < 8; i++) expect(await failure(createCashfreeOrder(input(`r${i}`)))).toMatchObject({ statusCode: 400 });
    expect(fetchMock).toHaveBeenCalledTimes(8); // every call still reached the provider
  });

  it("treats a network error as an outage and counts it towards opening the breaker", async () => {
    fetchMock.mockRejectedValue(new Error("socket hang up"));
    const { createCashfreeOrder, PaymentProviderUnavailableError } = await load();
    for (let i = 0; i < 5; i++) await failure(createCashfreeOrder(input(`r${i}`)));
    expect(await failure(createCashfreeOrder(input("r6")))).toBeInstanceOf(PaymentProviderUnavailableError);
  });

  it("passes a normal order through unchanged", async () => {
    fetchMock.mockImplementation(async () => ok({ cf_order_id: 1, order_id: "ok", order_amount: 1, order_currency: "INR", order_status: "ACTIVE", payment_session_id: "s" }));
    const { createCashfreeOrder } = await load();
    await expect(createCashfreeOrder(input("ok"))).resolves.toMatchObject({ order_id: "ok", payment_session_id: "s" });
  });
});
