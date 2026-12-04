import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const create = vi.fn();
vi.mock("server-only", () => ({}));
vi.mock("razorpay", () => ({
  default: class {
    orders = { create, fetch: vi.fn() };
    payments = { fetch: vi.fn() };
    paymentLink = { create: vi.fn(), fetch: vi.fn() };
  },
}));

async function load() {
  vi.resetModules(); // fresh circuit breaker registry for every test
  process.env.RAZORPAY_KEY_ID = "rzp_live_x";
  process.env.RAZORPAY_KEY_SECRET = "secret";
  return import("../src/lib/payments/razorpay");
}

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

/** Resolves with whatever the promise rejected with (the provider SDK rejects with plain objects, not Errors). */
const failure = (promise: Promise<unknown>) => promise.then(() => undefined, (error: unknown) => error);

describe("Razorpay calls: time limit and breaker", () => {
  // Block bodies on purpose: a hook that returns a function is treated as a cleanup callback and called.
  beforeEach(() => {
    create.mockReset();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("gives up on a hung provider after 12 seconds with a friendly error", async () => {
    create.mockImplementation(() => new Promise(() => undefined));
    const { createRazorpayOrder, PaymentProviderUnavailableError } = await load();
    vi.useFakeTimers(); // after the import: loading a module while timers are faked can hang
    const call = createRazorpayOrder({ amount: 79900, receipt: "r1" });
    const assertion = expect(call).rejects.toBeInstanceOf(PaymentProviderUnavailableError);
    await vi.advanceTimersByTimeAsync(12_001);
    await assertion;
  });

  it("opens after 5 provider failures and then fails instantly without calling the provider", async () => {
    create.mockRejectedValue({ statusCode: 502 });
    const { createRazorpayOrder, PaymentProviderUnavailableError } = await load();
    for (let i = 0; i < 5; i++) expect(await failure(createRazorpayOrder({ amount: 100, receipt: `r${i}` }))).toMatchObject({ statusCode: 502 });
    expect(create).toHaveBeenCalledTimes(5);
    expect(await failure(createRazorpayOrder({ amount: 100, receipt: "r6" }))).toBeInstanceOf(PaymentProviderUnavailableError);
    expect(create).toHaveBeenCalledTimes(5); // the sixth call never reached the provider
  });

  it("does not open for a 4xx answer (the provider is fine, the request was wrong)", async () => {
    create.mockRejectedValue({ statusCode: 400, error: { description: "bad amount" } });
    const { createRazorpayOrder } = await load();
    for (let i = 0; i < 8; i++) expect(await failure(createRazorpayOrder({ amount: 1, receipt: `r${i}` }))).toMatchObject({ statusCode: 400 });
    expect(create).toHaveBeenCalledTimes(8); // every call still reached the provider
  });

  it("passes a normal order through unchanged", async () => {
    create.mockResolvedValue({ id: "order_1", amount: 79900, currency: "INR" });
    const { createRazorpayOrder } = await load();
    await expect(createRazorpayOrder({ amount: 79900, receipt: "ok" })).resolves.toMatchObject({ id: "order_1" });
  });
});
