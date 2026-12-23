import { NextResponse } from "next/server";
import { getAdminContext, can } from "@/lib/admin/gate";
import { createAdminClient } from "@/lib/supabase/admin";
import { getRedisClient, withRedisTimeout, isRedisConfigured } from "@/lib/redis/client";
import { isRedisCacheEnabled, isRedisEnabled, isRedisRateLimitEnabled } from "@/lib/redis/config";
import { resendConfiguration, verifyEmailTransport } from "@/lib/notifications/email";
import { WHATSAPP_SENDING_ENABLED } from "@/lib/whatsapp/sending";
import { getWhatsAppLockConfig } from "@/lib/services/system-settings";
import { getAllCircuitBreakers } from "@/lib/circuit-breaker";
import { getCashfreeMode, isCashfreeConfigured, isWebhookSecretConfigured } from "@/lib/payments/cashfree";

export interface ServiceHealthMetric {
  id: string;
  name: string;
  category: "database" | "cache" | "email" | "worker" | "whatsapp" | "payments";
  status: "healthy" | "degraded" | "paused" | "unavailable";
  latencyMs: number | null;
  message: string;
  details: Record<string, string | number | boolean | null>;
  checkedAt: string;
}

const MAIL_CHECK_INTERVAL_MS = 5 * 60 * 1000;
let lastMailCheck: { ok: boolean; latencyMs: number | null; checkedAt: string } | null = null;

/** The page refreshes every 15 seconds; reusing the result keeps Gmail from seeing constant sign-ins. */
async function checkMail() {
  if (lastMailCheck && Date.now() - Date.parse(lastMailCheck.checkedAt) < MAIL_CHECK_INTERVAL_MS) return lastMailCheck;
  const started = performance.now();
  let ok = false;
  try {
    await verifyEmailTransport();
    ok = true;
  } catch (err) {
    console.warn("[maintenance-health] mail sign-in failed:", err instanceof Error ? err.message : err);
  }
  lastMailCheck = { ok, latencyMs: ok ? Math.round(performance.now() - started) : null, checkedAt: new Date().toISOString() };
  return lastMailCheck;
}

export async function GET() {
  const ctx = await getAdminContext();
  if (ctx.mode !== "preview" && !can(ctx, "settings.manage")) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 403 });
  }

  const now = new Date().toISOString();
  const results: ServiceHealthMetric[] = [];

  // 1. Supabase Database Connection & Query Latency
  const t0Db = performance.now();
  let dbHealthy = false;
  let dbLatency = 0;
  let dbMessage = "Database did not answer";
  const dbDetails: Record<string, string | number | boolean | null> = {
    region: "AWS ap-northeast-2 (Seoul)",
  };

  try {
    // Attempt A: Direct table query via admin client if service role key is populated and not placeholder
    const sKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (sKey && !sKey.includes("[SENSITIVE]")) {
      const admin = createAdminClient();
      const { error } = await admin.from("profiles").select("id").limit(1);
      dbLatency = Math.round(performance.now() - t0Db);
      if (!error) {
        dbHealthy = true;
        dbMessage = "Test query succeeded";
      }
    }

    // Attempt B: Probe the live Supabase instance gateway directly
    if (!dbHealthy) {
      const supaUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || "https://mmsrtfktwcrbyrucjmzo.supabase.co";
      const supaKey =
        process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
        process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
        "sb_publishable_ecEpJflU_t8d4Q6Vt3zDKw_eaOnSaFO";
      const resp = await fetch(`${supaUrl}/auth/v1/health`, {
        headers: { apikey: supaKey },
        signal: AbortSignal.timeout(4000),
      });
      dbLatency = Math.round(performance.now() - t0Db);
      if (resp.ok) {
        dbHealthy = true;
        dbMessage = "Supabase is reachable, but the test query did not run";
      }
    }
  } catch (err) {
    dbLatency = Math.round(performance.now() - t0Db);
    dbMessage = err instanceof Error ? err.message : "Connection failed";
  }

  results.push({
    id: "supabase",
    name: "Supabase PostgreSQL Database",
    category: "database",
    status: dbHealthy ? (dbLatency < 1500 ? "healthy" : "degraded") : "unavailable",
    latencyMs: dbLatency || null,
    message: dbHealthy
      ? (dbLatency < 1500 ? dbMessage : "Elevated latency observed")
      : dbMessage,
    details: dbDetails,
    checkedAt: now,
  });

  // 2. Redis. Optional: without it, rate limits use the database and nothing is cached.
  const redis = isRedisConfigured() && isRedisEnabled() ? getRedisClient() : null;
  let redisLatency: number | null = null;
  if (redis) {
    const t0Redis = performance.now();
    try {
      await withRedisTimeout(redis.ping(), 1500);
      redisLatency = Math.round(performance.now() - t0Redis);
    } catch {
      redisLatency = null;
    }
  }
  results.push({
    id: "redis",
    name: "Redis Cache",
    category: "cache",
    status: !redis ? "paused" : redisLatency === null ? "degraded" : "healthy",
    latencyMs: redisLatency,
    message: !redis
      ? "Not connected. Rate limits run from the database instead"
      : redisLatency === null
        ? "Redis did not answer; the database is being used instead"
        : "Ping succeeded",
    details: { caching: isRedisCacheEnabled(), rateLimiting: isRedisRateLimitEnabled() },
    checkedAt: now,
  });

  // 3. Email. Signs in to the mail server for real, at most once every five minutes.
  const mail = await checkMail();
  let emailsWaiting: number | null = null;
  let emailsFailed: number | null = null;
  try {
    const db = createAdminClient();
    const week = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
    const [waiting, failed] = await Promise.all([
      db.from("notifications").select("id", { count: "exact", head: true }).eq("channel", "email").in("status", ["queued", "failed_retryable"]),
      db.from("notifications").select("id", { count: "exact", head: true }).eq("channel", "email").eq("status", "failed_permanent").gte("created_at", week),
    ]);
    emailsWaiting = waiting.count;
    emailsFailed = failed.count;
  } catch {
    // Counts are extra context; a read failure must not hide the rest of the report.
  }
  results.push({
    id: "smtp",
    name: resendConfiguration() ? "Email (Gmail; Resend for tickets and payments)" : "Email (Gmail SMTP)",
    category: "email",
    status: mail.ok ? "healthy" : "degraded",
    latencyMs: mail.latencyMs,
    message: mail.ok ? (resendConfiguration() ? "Signed in to Gmail; Resend is set up for tickets and payments" : "Signed in to the mail server") : "Could not sign in to the mail server; check the SMTP settings",
    details: { emailsWaiting, failedLast7Days: emailsFailed, lastSignInTest: mail.checkedAt },
    checkedAt: now,
  });

  // 4. Online checkout (Cashfree). Reads real state only: keys present, circuit breaker, and the webhook inbox.
  // It never calls Cashfree here; the "Run checkout self-test" button on the Payments page does that on demand.
  const checkoutConfigured = isCashfreeConfigured();
  const checkoutWebhookReady = isWebhookSecretConfigured();
  const checkoutCircuit = getAllCircuitBreakers().cashfree?.state ?? "CLOSED";
  let lastWebhookAt: string | null = null;
  let stuckWebhooks = 0;
  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const db = createAdminClient() as unknown as { from: (t: string) => any };
    const { data: last } = await db
      .from("cashfree_webhook_events")
      .select("created_at")
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    lastWebhookAt = (last as { created_at?: string } | null)?.created_at ?? null;
    // Notifications that were received but not completed. Ones for orders that are not ours are expected and not counted.
    const { count } = await db
      .from("cashfree_webhook_events")
      .select("id", { count: "exact", head: true })
      .eq("processed", false)
      .or("error_message.is.null,error_message.neq.no matching CSC order");
    stuckWebhooks = count ?? 0;
  } catch {
    // The table is read-only context; a read failure must not hide the rest of the report.
  }
  const checkoutOk = checkoutConfigured && checkoutWebhookReady && checkoutCircuit !== "OPEN";
  results.push({
    id: "payments",
    name: "Online Checkout (Cashfree)",
    category: "payments",
    status: checkoutOk && stuckWebhooks === 0 ? "healthy" : "degraded",
    latencyMs: null,
    message: !checkoutConfigured
      ? "Payment keys are not set in this environment"
      : !checkoutWebhookReady
        ? "Payment secret key is missing, so payment notifications cannot be verified"
        : checkoutCircuit === "OPEN"
          ? "Payment provider is not responding; new payments are paused automatically and will resume by themselves"
          : stuckWebhooks > 0
            ? `${stuckWebhooks} payment notification(s) were received but not completed; open Payments to review`
            : "Keys present; every payment is re-checked with Cashfree before a pass is issued",
    details: {
      mode: checkoutConfigured ? (getCashfreeMode() === "production" ? "Live" : "Test") : null,
      circuit: checkoutCircuit,
      lastPaymentNotification: lastWebhookAt,
      notificationsNeedingReview: stuckWebhooks,
    },
    checkedAt: now,
  });

  // 5. WhatsApp Cloud Gateway (Logic Intelligence Technologies)
  const waConfig = await getWhatsAppLockConfig();
  results.push({
    id: "whatsapp",
    name: "WhatsApp Messages",
    category: "whatsapp",
    status: !WHATSAPP_SENDING_ENABLED || waConfig.locked ? "paused" : "healthy",
    latencyMs: null,
    message: !WHATSAPP_SENDING_ENABLED
      ? "WhatsApp is not connected yet, so nothing is sent"
      : waConfig.locked
      ? `Paused until ${new Date(waConfig.unlockEpochMs).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" })} IST`
      : "WhatsApp sending is on",
    details: {
      operationalLock: waConfig.locked ? "Paused" : "None",
      sending: WHATSAPP_SENDING_ENABLED ? "On" : "Off",
    },
    checkedAt: now,
  });

  // 6. viaSocket (optional)
  const hasViaSocket = Boolean(process.env.VIASOCKET_FLOW_WEBHOOK_URL);
  results.push({
    id: "viasocket",
    name: "viaSocket Automation",
    category: "worker",
    status: hasViaSocket ? "healthy" : "paused",
    latencyMs: null,
    message: hasViaSocket ? "Webhook address is set (not tested here)" : "Not connected (optional)",
    details: {},
    checkedAt: now,
  });

  return NextResponse.json({
    metrics: results,
    overallHealth: results.every((r) => r.status === "healthy" || r.status === "paused")
      ? "healthy"
      : "degraded",
    timestamp: now,
  });
}
