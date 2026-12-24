import { z } from "zod";
import { revalidatePath, revalidateTag } from "next/cache";
import { recordActivity, reservedAccess } from "@/lib/admin/reserved-access";
import { closeOrder } from "@/lib/payments/cashfree-orders";
import { createAdminClient } from "@/lib/supabase/admin";
import { authResponse, isSafeOrigin, readAuthBody } from "@/lib/auth/http";
import { distributedRateLimit, clientIp } from "@/lib/rate-limit";

const deletePaymentSchema = z.object({
  orderId: z.string().uuid("Valid order ID is required."),
});

export async function POST(request: Request) {
  try {
    if (!isSafeOrigin(request)) return authResponse({ error: "Permission denied." }, 403);
    const { admin: owner, refusal } = await reservedAccess("records.delete");
    if (refusal) return refusal;

    const admin = createAdminClient();

    // Distributed Rate Limiting
    const rateLimit = await distributedRateLimit(
      admin,
      "admin-delete-payment",
      `${owner.userId}:${clientIp(request)}`,
      30,
      60_000
    );
    if (!rateLimit.allowed) {
      return authResponse(
        { error: "Too many delete requests. Please slow down and try again shortly." },
        429
      );
    }

    const body = await readAuthBody(request);
    const parsed = deletePaymentSchema.safeParse(body);
    if (!parsed.success) {
      return authResponse(
        { error: parsed.error.issues[0]?.message || "Invalid order parameters." },
        400
      );
    }

    const { orderId } = parsed.data;

    const { data: order, error: fetchErr } = await admin
      .from("event_payment_orders")
      .select("id, order_reference, amount_paise, status, cashfree_payment_id, matched_evidence_id")
      .eq("id", orderId)
      .maybeSingle();
    if (fetchErr || !order) return authResponse({ error: "This payment record was not found." }, 404);

    // The record of money that was received stays: the report, refunds and audits need it.
    if (order.cashfree_payment_id || order.matched_evidence_id || order.status === "reconciled" || order.status === "verified") {
      return authResponse({ error: "Money was received for this order, so it cannot be deleted. If necessary, refund it in the Cashfree dashboard." }, 409);
    }

    // Nobody may pay for an order that no longer exists here.
    if ((await closeOrder(admin, order)).paid) {
      return authResponse({ error: "This order has just been paid, so it cannot be deleted. Press Check to issue the ticket." }, 409);
    }
    const { error: deleteErr } = await admin.from("event_payment_orders").delete().eq("id", orderId);
    if (deleteErr) {
      console.error("[payments] order not deleted:", deleteErr.message);
      return authResponse({ error: "The payment record could not be deleted. Please try again." }, 500);
    }

    await recordActivity(owner, "payment.deleted", { type: "payment", id: order.order_reference }, { amount_paise: order.amount_paise });

    // Revalidate paths & tags
    revalidatePath("/admin/payments");
    revalidateTag("payments", { expire: 0 });

    return authResponse({
      ok: true,
      message: `Payment order ${order.order_reference} deleted successfully.`,
      deletedOrderId: orderId,
    });
  } catch (err) {
    console.error("[payments] order not deleted:", err instanceof Error ? err.message : "unknown error");
    return authResponse({ error: "The payment record could not be deleted. Please try again." }, 500);
  }
}
