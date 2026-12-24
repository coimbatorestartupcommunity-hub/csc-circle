import { recordActivity, reservedAccess } from "@/lib/admin/reserved-access";
import { authResponse } from "@/lib/auth/http";
import { buildFinancialReportPdf, loadEventFinance } from "@/lib/finance/event-report";

export const maxDuration = 60;

/** Final financial report PDF. ?receipts=1 appends the expense receipts as pages. */
export async function GET(request: Request, { params }: { params: Promise<{ eventId: string }> }) {
  const { admin, refusal } = await reservedAccess("data.export");
  if (refusal) return refusal;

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
  await recordActivity(admin, includeReceipts ? "export.financial_report_with_receipts" : "export.financial_report", { type: "event", id: eventId }, { title: finance.event.title });
  const name = finance.event.title.replace(/[^A-Za-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 80) || "Event";
  return new Response(Buffer.from(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="Financial_Report_${includeReceipts ? "with_Receipts_" : ""}${name}.pdf"`,
      "Cache-Control": "private, no-store",
    },
  });
}
