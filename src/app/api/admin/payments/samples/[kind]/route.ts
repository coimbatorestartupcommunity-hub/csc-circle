import { getAdminContext, can } from "@/lib/admin/gate";
import { authResponse } from "@/lib/auth/http";
import { buildSampleDocument, isSampleKind } from "@/lib/finance/sample-documents";

export const maxDuration = 60;

/**
 * Sample receipt / financial report PDFs for the admin preview buttons.
 * Built from made-up data: reads nothing from the database and sends nothing to anyone.
 */
export async function GET(_request: Request, { params }: { params: Promise<{ kind: string }> }) {
  const ctx = await getAdminContext();
  if (ctx.mode !== "live" || !(can(ctx, "payments.verify") || can(ctx, "settings.read"))) return authResponse({ error: "Unauthorized" }, 403);

  const { kind } = await params;
  if (!isSampleKind(kind)) return authResponse({ error: "Not found" }, 404);

  const pdf = await buildSampleDocument(kind);
  return new Response(Buffer.from(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="sample-${kind}.pdf"`,
      "Cache-Control": "private, no-store",
    },
  });
}
