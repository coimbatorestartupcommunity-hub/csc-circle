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
  const pdf = await buildFinancialReportPdf(finance, { includeReceipts });
  const slug = finance.event.title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60);
  return new Response(Buffer.from(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="financial-report-${slug}.pdf"`,
      "Cache-Control": "private, no-store",
    },
  });
}
