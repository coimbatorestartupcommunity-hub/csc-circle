import { recordActivity, reservedAccess } from "@/lib/admin/reserved-access";
import { authResponse } from "@/lib/auth/http";
import { loadReceipt } from "@/lib/finance/payer-documents";
import { buildReceiptPdf } from "@/lib/finance/receipt-pdf";
import { createAdminClient } from "@/lib/supabase/admin";

/** The receipt of one paid order as a PDF: the same document the customer got by email. */
export async function GET(_request: Request, { params }: { params: Promise<{ orderReference: string }> }) {
  const { admin, refusal } = await reservedAccess("data.export");
  if (refusal) return refusal;

  const { orderReference } = await params;
  if (!/^CSC-ORD-[0-9A-Z]{8,32}$/.test(orderReference)) return authResponse({ error: "Order not found." }, 404);
  const receipt = await loadReceipt(createAdminClient(), { order_reference: orderReference });
  if (!receipt) return authResponse({ error: "A receipt is only available for paid orders." }, 404);

  const pdf = await buildReceiptPdf(receipt);
  await recordActivity(admin, "export.receipt", { type: "payment", id: orderReference }, { title: receipt.eventTitle, name: receipt.payerName });
  return new Response(Buffer.from(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="Receipt-CSC-RCT-${orderReference.replace(/^CSC-ORD-/, "")}.pdf"`,
      "Cache-Control": "private, no-store",
    },
  });
}
