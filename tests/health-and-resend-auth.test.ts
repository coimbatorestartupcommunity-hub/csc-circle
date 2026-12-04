import { beforeEach, describe, expect, it, vi } from "vitest";

const SECRET = "s".repeat(40);
const admin = { error: null as null | { message: string } };

vi.mock("server-only", () => ({}));
vi.mock("razorpay", () => ({ default: class {} }));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({ from: () => ({ select: () => ({ limit: async () => ({ error: admin.error }) }) }) }),
}));
vi.mock("@/lib/admin/gate", () => ({ getAdminContext: vi.fn(async () => ({ mode: "demo", permissions: new Set() })) }));
vi.mock("@/lib/notifications/schedule", () => ({ scheduleNotificationDelivery: vi.fn(), drainNotificationQueue: vi.fn() }));

const req = (path: string, headers: Record<string, string> = {}) => new Request(`https://csc.test${path}`, { headers });

describe("health endpoint", () => {
  beforeEach(() => {
    admin.error = null;
    process.env.CRON_SECRET = SECRET;
    process.env.RAZORPAY_KEY_ID = "rzp_live_x";
    process.env.RAZORPAY_KEY_SECRET = "k";
    process.env.RAZORPAY_WEBHOOK_SECRET = "w";
    process.env.MSG91_AUTH_KEY = "m";
  });

  it("answers the quick liveness check without credentials", async () => {
    const { GET } = await import("../src/app/api/internal/health/route");
    const res = await GET(req("/api/internal/health"));
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ status: "healthy" });
  });

  it("refuses the deep check without the bearer token", async () => {
    const { GET } = await import("../src/app/api/internal/health/route");
    expect((await GET(req("/api/internal/health?deep=1"))).status).toBe(401);
    expect((await GET(req("/api/internal/health?deep=1", { authorization: "Bearer wrong" }))).status).toBe(401);
  });

  it("reports healthy when the database answers and payments are configured, without leaking any value", async () => {
    const { GET } = await import("../src/app/api/internal/health/route");
    const res = await GET(req("/api/internal/health?deep=1", { authorization: `Bearer ${SECRET}` }));
    const text = await res.text();
    expect(res.status).toBe(200);
    expect(JSON.parse(text).checks).toMatchObject({ database: { ok: true }, payments: { configured: true, webhookSecret: true }, whatsapp: { configured: true } });
    expect(text).not.toContain(SECRET);
    expect(text).not.toContain("rzp_live_x");
  });

  it("reports degraded with HTTP 503 when the database fails", async () => {
    admin.error = { message: "boom" };
    const { GET } = await import("../src/app/api/internal/health/route");
    const res = await GET(req("/api/internal/health?deep=1", { authorization: `Bearer ${SECRET}` }));
    expect(res.status).toBe(503);
    expect(await res.json()).toMatchObject({ status: "degraded", checks: { database: { ok: false } } });
  });
});

describe("resend-all-passes authorization", () => {
  beforeEach(() => { process.env.CRON_SECRET = SECRET; });
  const call = (path: string, headers: Record<string, string> = {}) =>
    import("../src/app/api/admin/events/[eventId]/resend-all-passes/route").then(({ POST }) =>
      POST(new Request(`https://csc.test${path}`, { method: "POST", headers }), { params: Promise.resolve({ eventId: "x" }) } as never),
    );

  it("no longer accepts the old shared key, in the URL or as a bearer token", async () => {
    expect((await call("/x?key=csc-resend-passes-2026")).status).toBe(403);
    expect((await call("/x", { authorization: "Bearer csc-resend-passes-2026" })).status).toBe(403);
  });

  it("rejects a wrong bearer token and anonymous callers", async () => {
    expect((await call("/x", { authorization: "Bearer nope" })).status).toBe(403);
    expect((await call("/x")).status).toBe(403);
  });
});
