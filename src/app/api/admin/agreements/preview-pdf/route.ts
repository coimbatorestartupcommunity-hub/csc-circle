import { NextResponse } from "next/server";
import { getAdminContext, can } from "@/lib/admin/gate";
import {
  AGREEMENT_TYPE_META,
  CSC_SIGNATORY,
  buildAgreementSections,
  LEADERSHIP_PROFILES,
  type AgreementType,
  type LeadershipRoleKey,
} from "@/lib/agreements/templates";
import { getTodayIstDate } from "@/lib/agreements/dates";
import { computeAgreementHash } from "@/lib/agreements/hash";
import { generateAgreementPdf } from "@/lib/agreements/pdf";
import { sampleAgreement } from "@/lib/agreements/samples";

export async function GET(request: Request) {
  const ctx = await getAdminContext();
  const allowed =
    ctx.mode === "preview" ||
    (ctx.mode === "live" &&
      (can(ctx, "settings.read") || can(ctx, "content.manage")));
  if (!allowed) return new NextResponse("Unauthorized", { status: 403 });

  const url = new URL(request.url);
  const rawType = (url.searchParams.get("type") ?? "tech_partner") as AgreementType;
  const type: AgreementType = rawType in AGREEMENT_TYPE_META ? rawType : "tech_partner";
  const rawRole = (url.searchParams.get("role") ?? "cto") as LeadershipRoleKey;
  const leadershipRole: LeadershipRoleKey = rawRole in LEADERSHIP_PROFILES ? rawRole : "cto";

  const meta = AGREEMENT_TYPE_META[type];
  const effectiveDate = getTodayIstDate();
  const sample = sampleAgreement(type, leadershipRole, effectiveDate);
  const { recipientName: sampleName, recipientRole: sampleRole, recipientOrg: sampleOrg, recipientEmail: sampleEmail } = sample;
  const sections = buildAgreementSections(sample);

  const referenceCode = `CSC-AGR-${new Date().getFullYear()}-SAMPLE`;
  const signedAt = new Date().toISOString();
  const documentHash = computeAgreementHash({
    referenceCode,
    agreementType: type,
    title: meta.defaultTitle,
    recipientEmail: sampleEmail,
    effectiveDate,
    sections,
    signedName: sampleName,
    signedAt,
  });

  const pdfBuffer = await generateAgreementPdf({
    referenceCode,
    title: meta.defaultTitle,
    eyebrow: meta.defaultEyebrow,
    subtitle: meta.defaultSubtitle,
    effectiveDate,
    durationLabel: meta.defaultDuration,
    recipientName: sampleName,
    recipientRole: sampleRole,
    recipientOrg: sampleOrg,
    recipientEmail: sampleEmail,
    cscSignatoryName: CSC_SIGNATORY.name,
    cscSignatoryRole: CSC_SIGNATORY.role,
    sections,
    status: "signed",
    signedName: sampleName,
    signedEmail: sampleEmail,
    signedRole: sampleRole,
    signedOrg: sampleOrg,
    signedAt,
    issuedAt: signedAt,
    acceptedSections: sections.length,
    documentHash,
    signsAsPerson: type === "speaker_mentor",
    event: type === "event_collaboration" ? { name: sample.formData?.eventName ?? "", date: sample.formData?.eventDate ?? "", venue: sample.formData?.eventVenue ?? "" } : null,
    // Shows where the partner's logo goes.
    partnerLogos: ["strategic_mou", "event_collaboration", "sponsorship", "custom"].includes(type) ? [{ name: sampleOrg, logo: null }] : [],
  });

  return new NextResponse(new Uint8Array(pdfBuffer), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="${referenceCode}.pdf"`,
      "Cache-Control": "private, no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0",
      "Pragma": "no-cache",
      "Expires": "0",
      "Surrogate-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      "X-Frame-Options": "SAMEORIGIN",
      "Content-Security-Policy": "frame-ancestors 'self'",
    },
  });
}
