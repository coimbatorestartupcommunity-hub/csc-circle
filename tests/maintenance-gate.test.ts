// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const m = vi.hoisted(() => ({ config: vi.fn(), claims: vi.fn(), roles: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/services/system-settings", () => ({ getWebsiteMaintenanceConfig: m.config }));
vi.mock("@supabase/ssr", () => ({
  createServerClient: () => {
    const chain: Record<string, unknown> = {};
    for (const k of ["select", "eq", "is", "in", "limit", "or"]) chain[k] = () => chain;
    chain.maybeSingle = m.roles;
    chain.then = (ok: (v: unknown) => unknown) => Promise.resolve(m.roles()).then((r: { data: unknown }) => ok({ data: r?.data ? [r.data] : [], error: null }));
    return { auth: { getClaims: m.claims }, from: () => chain };
  },
}));

import { proxy } from "@/proxy";
import { clearMaintenanceStateCache, isOpenDuringMaintenance } from "@/lib/maintenance/gate";

const END = Date.parse("2026-12-28T18:30:00Z"); // 29 December 2026, 12:00 AM IST
const visit = (path: string, cookie = false) =>
  proxy(new NextRequest(`http://localhost${path}`, cookie ? { headers: { cookie: "sb-127-auth-token=x" } } : undefined));

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: END - 3_600_000 });
  clearMaintenanceStateCache();
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://127.0.0.1:54321");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "local-test-publishable-key");
  m.config.mockResolvedValue({ enabled: true, unlockEpochMs: END });
  m.claims.mockResolvedValue({ data: { claims: { sub: "00000000-0000-4000-8000-000000000001" } }, error: null });
  m.roles.mockResolvedValue({ data: null, error: null });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});

describe("website maintenance mode", () => {
  it("sends visitors to the maintenance page", async () => {
    for (const path of ["/", "/events", "/membership"]) {
      const res = await visit(path);
      expect(res.status).toBe(307);
      expect(new URL(res.headers.get("location")!).pathname).toBe("/maintenance");
    }
  });

  it("answers closed APIs with 503 and leaves payments and WhatsApp open", async () => {
    expect((await visit("/api/member/opportunities")).status).toBe(503);
    expect((await visit("/api/webhooks/cashfree")).status).toBe(200);
    expect((await visit("/api/webhooks/whatsapp")).status).toBe(200);
    expect(isOpenDuringMaintenance("/api/auth/signup")).toBe(false);
    expect(isOpenDuringMaintenance("/api/webhooks-other")).toBe(false);
  });

  it("keeps ordinary members out and lets administrators in", async () => {
    expect(new URL((await visit("/events", true)).headers.get("location")!).pathname).toBe("/maintenance");
    m.roles.mockResolvedValue({ data: { user_id: "x", role: "super_admin" }, error: null });
    const res = await visit("/events", true);
    expect(res.headers.get("location")).toBeNull();
    expect(res.status).toBe(200);
  });

  it("opens the site by itself at the end time, without waiting for the saved copy to expire", async () => {
    expect((await visit("/events")).status).toBe(307);
    vi.setSystemTime(END);
    expect((await visit("/events")).status).toBe(200);
  });

  it("keeps the site open when the setting cannot be read", async () => {
    m.config.mockRejectedValue(new Error("database down"));
    expect((await visit("/events")).status).toBe(200);
  });
});
