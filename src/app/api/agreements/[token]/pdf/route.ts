import { agreementsTable, type DigitalAgreementRow } from "@/lib/agreements/db";
import { agreementPdf } from "@/lib/agreements/record";

/** The agreement as a PDF for the person with the signing link. "?version=original" gives the text as it was signed. */
export async function GET(request: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  if (!token || token.length < 32) return new Response(null, { status: 404 });

  const { data, error } = await agreementsTable().select("*").eq("signing_token", token).maybeSingle();
  if (error || !data) return new Response(null, { status: 404 });

  const { filename, pdf } = await agreementPdf(data as DigitalAgreementRow, new URL(request.url).searchParams.get("version") === "original" ? "original" : "current");
  return new Response(new Uint8Array(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
