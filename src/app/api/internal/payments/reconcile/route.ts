import { hasCronSecret } from "@/lib/internal/cron-auth";
import { recheckOpenCashfreeOrders } from "@/lib/payments/cashfree-orders";
import { createAdminClient } from "@/lib/supabase/admin";

export const maxDuration = 300;

/** The daily check of open orders (vercel.json): a payment whose notification got lost is found here. */
export async function GET(request: Request) {
  if (!hasCronSecret(request, [{ value: process.env.CRON_SECRET, minLength: 16 }])) {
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
      { error: "The payments could not be checked.", details: error instanceof Error ? error.message : String(error) },
      { status: 500, headers: { "Cache-Control": "no-store" } }
    );
  }
}
