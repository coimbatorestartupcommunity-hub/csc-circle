import { hasCronSecret } from "@/lib/internal/cron-auth";
import { recheckOpenCashfreeOrders } from "@/lib/payments/cashfree-orders";
import { createAdminClient } from "@/lib/supabase/admin";

export const maxDuration = 300;

function verifyAuth(request: Request): boolean {
  return hasCronSecret(
    request,
    [
      // Vercel Cron (vercel.json) authenticates with the project's CRON_SECRET.
      { value: process.env.CRON_SECRET, minLength: 16 },
      // Any other scheduler uses the dedicated reconciliation secret.
      { value: process.env.CSC_PAYMENT_RECONCILE_SECRET || process.env.RECONCILIATION_CRON_SECRET, minLength: 32 },
    ],
    ["x-reconcile-secret"],
  );
}

export async function GET(request: Request) {
  if (!verifyAuth(request)) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const summary = await recheckOpenCashfreeOrders(createAdminClient());
    return Response.json(summary, {
      status: summary.ok ? 200 : 207,
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    return Response.json(
      { error: "Payment reconciliation process failed", details: error instanceof Error ? error.message : String(error) },
      { status: 500, headers: { "Cache-Control": "no-store" } }
    );
  }
}

export async function POST(request: Request) {
  return GET(request);
}
