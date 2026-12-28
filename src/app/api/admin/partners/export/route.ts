import { recordActivity, reservedAccess } from "@/lib/admin/reserved-access";
import { authResponse } from "@/lib/auth/http";
import { callListPdf } from "@/lib/partners/pdf";
import { listPartners } from "@/lib/partners/store";
import { pdfDownload } from "@/lib/pdf/download";

/** All contacts as a PDF to work with on the phone. */
export async function GET() {
  const { admin, refusal } = await reservedAccess("data.export");
  if (refusal) return refusal;
  try {
    const contacts = await listPartners();
    if (!contacts.length) return authResponse({ error: "There is no contact in the list yet." }, 404);
    const pdf = await callListPdf(contacts);
    await recordActivity(admin, "export.partner_contacts", { type: "export", id: "pdf" }, { records: contacts.length });
    return pdfDownload(pdf, "CSC_Partner_Contacts");
  } catch (error) {
    console.error("[partners] export", error instanceof Error ? error.message : "unknown error");
    return authResponse({ error: "The PDF could not be created. Please try again." }, 503);
  }
}
