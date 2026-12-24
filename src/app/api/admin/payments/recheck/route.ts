import { z } from "zod";
import { revalidatePath } from "next/cache";
import { can, getAdminContext } from "@/lib/admin/gate";
import { recordActivity } from "@/lib/admin/reserved-access";
import { authResponse, isSafeOrigin, readAuthBody } from "@/lib/auth/http";
import { settleCashfreePayment } from "@/lib/payments/cashfree-orders";
import { clientIp, distributedRateLimit } from "@/lib/rate-limit";
import { createAdminClient } from "@/lib/supabase/admin";

const schema = z.object({ orderId: z.uuid() });

/**
 * Asks Cashfree about one order right away, for example when someone says "I have paid but have no ticket", or after a seat
 * was added to a full event. The ticket is issued only if Cashfree confirms the payment.
 */
export async function POST(request: Request) {
  if (!isSafeOrigin(request)) return authResponse({ error: "Request origin could not be verified." }, 403);
  const ctx = await getAdminContext();
  if (ctx.mode !== "live" || !ctx.userId || !can(ctx, "payments.verify")) return authResponse({ error: "You do not have access to payments." }, 403);
  const parsed = schema.safeParse(await readAuthBody(request));
  if (!parsed.success) return authResponse({ error: "Order not found." }, 404);

  const admin = createAdminClient();
  const limit = await distributedRateLimit(admin, "admin-payment-recheck", `${ctx.userId}:${clientIp(request)}`, 20, 60_000);
  if (!limit.allowed) return authResponse({ error: "Too many checks. Please wait a minute." }, 429);

  const { data: order, error } = await admin.from("event_payment_orders").select("*").eq("id", parsed.data.orderId).maybeSingle();
  if (error) return authResponse({ error: "The order could not be read. Please try again." }, 503);
  if (!order) return authResponse({ error: "Order not found." }, 404);

  const result = await settleCashfreePayment(admin, order, "recheck");
  await recordActivity({ ...ctx, userId: ctx.userId }, "payment.rechecked", { type: "payment", id: order.order_reference }, { name: order.full_name, result: result.ok ? "confirmed" : result.state });
  revalidatePath("/admin/payments");

  if (result.ok) return authResponse({ ok: true, state: "confirmed", message: `Payment confirmed. The ticket was sent to ${order.full_name}.` });
  const message = {
    not_paid: "Cashfree has not received a payment for this order.",
    pending: "The payment is still being processed by the bank. Please check again in a few minutes.",
    refunded: "This payment was refunded, so no ticket is issued.",
    review: `The money has arrived, but the ticket still cannot be issued: ${result.error}`,
    error: "Cashfree could not be reached. Please try again in a minute.",
  }[result.state];
  return authResponse({ ok: true, state: result.state, message });
}
