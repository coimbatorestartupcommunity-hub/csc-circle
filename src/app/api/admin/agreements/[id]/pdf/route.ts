import { recordActivity, reservedAccess } from "@/lib/admin/reserved-access";
import { agreementsTable, type DigitalAgreementRow } from "@/lib/agreements/db";
import { agreementPdf } from "@/lib/agreements/record";

/** The agreement as a PDF. "?version=original" gives the text as it was signed, "?view=1" is the preview on the page. */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { admin, refusal } = await reservedAccess("data.export");
  if (refusal) return refusal;
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return new Response(null, { status: 404 });

  const { data, error } = await agreementsTable().select("*").eq("id", id).maybeSingle();
  if (error || !data) return new Response(null, { status: 404 });

  const agreement = data as DigitalAgreementRow;
  const query = new URL(request.url).searchParams;
  const version = query.get("version") === "original" ? "original" : "current";
  const isPreview = query.get("view") === "1";
  const { filename, pdf } = await agreementPdf(agreement, version);
  if (!isPreview) await recordActivity(admin, "export.agreement", { type: "agreement", id }, { title: agreement.title, reference: agreement.reference_code, recipient: agreement.recipient_name });
  return new Response(new Uint8Array(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `${isPreview ? "inline" : "attachment"}; filename="${filename}"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
