import { getAdminContext, can } from "@/lib/admin/gate";
import { authResponse, isSafeOrigin } from "@/lib/auth/http";
import { distributedRateLimit, clientIp } from "@/lib/rate-limit";
import { createAdminClient } from "@/lib/supabase/admin";
import { runCheckoutSelfTest } from "@/lib/payments/razorpay";

/**
 * Admin-only checkout self-test. Creates and reads back an unpaid 1 rupee order with the live keys
 * to prove they work. No money moves, and no secret is returned.
 */
export async function POST(request: Request) {
  const ctx = await getAdminContext();
  if (ctx.mode !== "live" || !ctx.userId || !can(ctx, "payments.verify")) {
    return authResponse({ error: "Unauthorized" }, 403);
  }
  if (!isSafeOrigin(request)) return authResponse({ error: "Request origin could not be verified." }, 403);

  const limit = await distributedRateLimit(createAdminClient(), "admin-checkout-selftest", `${ctx.userId}:${clientIp(request)}`, 5, 60_000);
  if (!limit.allowed) return authResponse({ error: "Please wait a minute before running the self-test again." }, 429);

  const result = await runCheckoutSelfTest();
  return authResponse(result, 200);
}
