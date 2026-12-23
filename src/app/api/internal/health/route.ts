import { WHATSAPP_SENDING_ENABLED } from "@/lib/whatsapp/sending";
import { NextResponse } from "next/server";
import { timingSafeEqual } from "node:crypto";
import { getAllCircuitBreakers } from "@/lib/circuit-breaker";
import { createAdminClient } from "@/lib/supabase/admin";
import { isCashfreeConfigured, isWebhookSecretConfigured } from "@/lib/payments/cashfree";

const NO_STORE = { "Cache-Control": "no-store" };

/** Constant-time check of the bearer token against CRON_SECRET. */
function isDeepCheckAuthorized(request: Request): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret || secret.length < 32) return false;
  const presented = (request.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  return presented.length === secret.length && timingSafeEqual(Buffer.from(presented), Buffer.from(secret));
}

/** Rejects if the work takes longer than `ms`, so a hung dependency cannot hang the health check too. */
function within<T>(work: PromiseLike<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`timed out after ${ms}ms`)), ms);
    Promise.resolve(work).then(
      (value) => { clearTimeout(timer); resolve(value); },
      (error) => { clearTimeout(timer); reject(error); },
    );
  });
}

/**
 * GET /api/internal/health            quick liveness answer, open to uptime monitors.
 * GET /api/internal/health?deep=1     checks the things a booking needs, and needs
 *                                     "Authorization: Bearer <CRON_SECRET>".
 * The deep check reports only yes/no and timings. It never returns a key or any other value.
 */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const base = {
    timestamp: new Date().toISOString(),
    uptimeSeconds: Math.floor(process.uptime()),
    circuits: getAllCircuitBreakers(),
  };

  if (url.searchParams.get("deep") !== "1") {
    return NextResponse.json({ status: "healthy", ...base }, { headers: NO_STORE });
  }
  if (!isDeepCheckAuthorized(request)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401, headers: NO_STORE });
  }

  const started = Date.now();
  let database = { ok: false, ms: 0, error: undefined as string | undefined };
  try {
    const { error } = await within(createAdminClient().from("events").select("id").limit(1), 3_000);
    database = { ok: !error, ms: Date.now() - started, error: error ? "query failed" : undefined };
  } catch (err) {
    database = { ok: false, ms: Date.now() - started, error: err instanceof Error ? err.message : "failed" };
  }

  const payments = {
    configured: isCashfreeConfigured(),
    webhookSecret: isWebhookSecretConfigured(),
    circuit: base.circuits.cashfree?.state ?? "CLOSED",
  };
  const whatsapp = { configured: WHATSAPP_SENDING_ENABLED };

  const healthy = database.ok && payments.configured && payments.webhookSecret && payments.circuit !== "OPEN";
  return NextResponse.json(
    { status: healthy ? "healthy" : "degraded", checks: { database, payments, whatsapp }, ...base },
    { status: healthy ? 200 : 503, headers: NO_STORE },
  );
}
