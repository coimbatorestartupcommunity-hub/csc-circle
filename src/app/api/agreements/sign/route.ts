import { NextResponse } from "next/server";
import { z } from "zod";
import { getAuthUser } from "@/lib/supabase/server";
import { authResponse, isSafeOrigin, readAuthBody } from "@/lib/auth/http";
import { rateLimit } from "@/lib/rate-limit";
import { agreementsTable, type DigitalAgreementRow } from "@/lib/agreements/db";
import { computeAgreementHash } from "@/lib/agreements/hash";
import { siteConfig } from "@/lib/content/site";
import { sendSignedAgreementEmailsAndAlerts } from "@/lib/agreements/notify";
import { agreementPdf } from "@/lib/agreements/record";

const signSchema = z.object({
  token: z.string().trim().min(32).max(128),
  signedName: z.string().trim().min(2, "Enter your full legal name to sign.").max(140),
  signedRole: z.string().trim().max(160).optional().default(""),
  signedOrg: z.string().trim().max(180).optional().default(""),
  /** The headings of the sections the signer accepted one by one. */
  acceptedSections: z.array(z.string().max(300)).max(60),
  accepted: z.literal(true, {
    message: "Please confirm that you have read and accept all terms of this agreement.",
  }),
});

export async function POST(request: Request) {
  if (!isSafeOrigin(request)) {
    return authResponse({ error: "Request origin could not be verified." }, 403);
  }

  const clientIp = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "unknown";
  const user = await getAuthUser();
  if (!user || !user.email) {
    return authResponse(
      { error: "Please log in with your verified email address before signing this agreement." },
      401,
    );
  }

  if (!rateLimit(`agreement-sign:${user.id}`, 8, 60_000).allowed) {
    return authResponse({ error: "Too many attempts. Please wait a moment." }, 429);
  }

  const body = await readAuthBody(request);
  const parsed = signSchema.safeParse(body);
  if (!parsed.success) {
    return authResponse({ error: parsed.error.issues[0]?.message ?? "Invalid signature details." }, 422);
  }

  const { token, signedName, signedRole, signedOrg, acceptedSections } = parsed.data;
  const { data, error } = await agreementsTable()
    .select("*")
    .eq("signing_token", token)
    .maybeSingle();

  const agreement = data as DigitalAgreementRow | null;
  if (error || !agreement) {
    return authResponse({ error: "Agreement link is invalid or unavailable." }, 404);
  }

  if (agreement.recipient_email.toLowerCase().trim() !== user.email.toLowerCase().trim()) {
    return authResponse(
      {
        error: `This agreement is addressed to ${agreement.recipient_email}. You are currently signed in as ${user.email}. Please sign in with ${agreement.recipient_email} to sign.`,
      },
      403,
    );
  }

  if (agreement.status === "signed") {
    return authResponse({ error: "This agreement has already been signed." }, 409);
  }
  if (agreement.status === "voided") {
    return authResponse({ error: "This agreement has been voided by CSC." }, 409);
  }
  if (agreement.status === "draft") {
    return authResponse({ error: "This agreement has not been issued for signing yet." }, 409);
  }
  if (agreement.expires_at && new Date(agreement.expires_at).getTime() < Date.now()) {
    return authResponse({ error: "This signing link has expired. Request a fresh link from CSC." }, 410);
  }

  const open = agreement.sections.filter((section) => !acceptedSections.includes(section.heading)).length;
  if (open > 0) {
    return authResponse({ error: `Please read and accept every section before signing. ${open} ${open === 1 ? "section is" : "sections are"} not accepted yet.` }, 422);
  }

  const signedAt = new Date().toISOString();
  const signedUserAgent = (request.headers.get("user-agent") ?? "unknown").slice(0, 300);

  const finalRole = signedRole || agreement.recipient_role;
  const finalOrg = signedOrg || agreement.recipient_org;
  const signerEmail = user?.email
    ? user.email.toLowerCase()
    : agreement.recipient_email.toLowerCase();

  const documentHash = computeAgreementHash({
    referenceCode: agreement.reference_code,
    agreementType: agreement.agreement_type,
    title: agreement.title,
    recipientEmail: agreement.recipient_email,
    effectiveDate: agreement.effective_date,
    sections: agreement.sections,
    signedName,
    signedAt,
  });

  const { data: updated, error: updateError } = await agreementsTable()
    .update({
      status: "signed",
      signed_name: signedName,
      signed_email: signerEmail,
      signed_role: finalRole,
      signed_org: finalOrg,
      signed_at: signedAt,
      signed_ip: clientIp,
      signed_user_agent: signedUserAgent,
      signed_user_id: user?.id ?? null,
      document_hash: documentHash,
      accepted_sections: agreement.sections.length,
      updated_at: signedAt,
    })
    .eq("id", agreement.id)
    .in("status", ["sent", "opened"])
    .select("*")
    .single();

  if (updateError || !updated) {
    return authResponse({ error: "Could not finalize signature. Please try again." }, 409);
  }

  const finalized = updated as DigitalAgreementRow;
  // The signature is saved from here on. A problem with the PDF or an email must not look like a failed signature.
  const emailed = await agreementPdf(finalized)
    .then(({ pdf }) =>
      sendSignedAgreementEmailsAndAlerts({
        agreementId: finalized.id,
        referenceCode: finalized.reference_code,
        title: finalized.title,
        recipientEmail: finalized.recipient_email,
        recipientName: finalized.recipient_name,
        signedName,
        signedAt,
        agreementUrl: `${siteConfig.url}/agreements/sign/${token}`,
        pdfBuffer: pdf,
      }),
    )
    .catch((err: unknown) => {
      console.error("[agreements] signed copy could not be sent:", err instanceof Error ? err.message : "unknown error");
      return false;
    });

  return NextResponse.json({
    ok: true,
    emailed,
    agreement: {
      id: finalized.id,
      reference_code: finalized.reference_code,
      status: finalized.status,
      signed_name: finalized.signed_name,
      signed_at: finalized.signed_at,
      document_hash: finalized.document_hash,
    },
  });
}
