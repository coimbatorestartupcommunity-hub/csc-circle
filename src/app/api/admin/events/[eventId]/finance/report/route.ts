import { getAdminContext, can } from "@/lib/admin/gate";
import { authResponse } from "@/lib/auth/http";
import { buildFinancialReportPdf, loadEventFinance } from "@/lib/finance/event-report";

export const maxDuration = 60;

/** Final financial report PDF. ?receipts=1 appends the expense receipts as pages. */
export async function GET(request: Request, { params }: { params: Promise<{ eventId: string }> }) {
  const ctx = await getAdminContext();
  if (ctx.mode !== "live" || !can(ctx, "payments.verify")) return authResponse({ error: "Unauthorized" }, 403);

  const { eventId } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(eventId)) return authResponse({ error: "Not found" }, 404);

  const finance = await loadEventFinance(eventId).catch((err) => {
    console.error("[finance] load failed:", err);
    return undefined;
  });
  if (finance === undefined) return authResponse({ error: "Could not load the event finances." }, 503);
  if (finance === null) return authResponse({ error: "Event not found." }, 404);

  const includeReceipts = new URL(request.url).searchParams.get("receipts") === "1";
  let pdf: Uint8Array;
  try {
    pdf = await buildFinancialReportPdf(finance, { includeReceipts });
  } catch (err) {
    console.error("[finance] report build failed:", err);
    return authResponse({ error: "The report could not be created. Please try again." }, 500);
  }
  const name = finance.event.title.replace(/[^A-Za-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 80) || "Event";
  return new Response(Buffer.from(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="Financial_Report_${includeReceipts ? "with_Receipts_" : ""}${name}.pdf"`,
      "Cache-Control": "private, no-store",
    },
  });
}
