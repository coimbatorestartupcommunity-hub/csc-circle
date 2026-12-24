import "server-only";
import { agreementsTable, downloadPartnerLogo, type DigitalAgreementRow } from "@/lib/agreements/db";
import { createAdminClient } from "@/lib/supabase/admin";
import { reportLogo, type LooseClient, type Organization } from "@/lib/finance/finance-settings";
import { computeAgreementHash } from "@/lib/agreements/hash";
import { generateAgreementPdf } from "@/lib/agreements/pdf";

export const SEAL_CODE = /^[0-9a-f]{64}$/;

/** The agreement exactly as it was signed, before any later change. */
export function originalVersion(row: DigitalAgreementRow): DigitalAgreementRow {
  const first = row.amendments?.[0];
  return first ? { ...row, ...first.previous, amendments: [] } : row;
}

/** Whether the stored text still gives the stored seal. */
export function sealMatches(row: DigitalAgreementRow): boolean {
  const last = row.amendments?.at(-1);
  return row.document_hash === computeAgreementHash({
    referenceCode: row.reference_code,
    agreementType: row.agreement_type,
    title: row.title,
    recipientEmail: row.recipient_email,
    effectiveDate: row.effective_date,
    sections: row.sections,
    signedName: row.signed_name,
    signedAt: row.signed_at,
    amendment: last ? { number: last.number, amendedAt: last.amended_at, replaces: last.previous.document_hash ?? "" } : undefined,
  });
}

/** Whoever has the signing link can open and sign the agreement, so it is only given to the person who sends agreements. */
export function withSigningLink(row: DigitalAgreementRow, allowed: boolean): DigitalAgreementRow {
  return allowed ? row : { ...row, signing_token: "" };
}

/** The other organisers of an event, as typed in the agreement form. */
export function otherOrganisers(row: Pick<DigitalAgreementRow, "form_data">): string[] {
  return (row.form_data?.otherOrganisers ?? "").split(/[,;\n]+/).map((name) => name.trim()).filter(Boolean);
}

/**
 * The logos on the PDF: the one the second party uploaded, otherwise the one saved for this organisation in
 * Collaborations, then the logos of the other organisers. The Technology Partner's own logo is on every page anyway.
 */
async function partnerLogos(row: DigitalAgreementRow): Promise<{ name: string; logo: string | Buffer | null }[]> {
  if (row.agreement_type === "tech_partner") return [];
  const isOwnTeam = row.agreement_type === "leadership_charter";
  const uploaded = await downloadPartnerLogo(row.partner_logo_path);
  if (isOwnTeam) return uploaded ? [{ name: row.recipient_name, logo: uploaded }] : [];

  const wanted = [row.recipient_org, ...otherOrganisers(row)].filter(Boolean);
  const saved = new Map<string, string | null>();
  if (wanted.length) {
    const { data, error } = await (createAdminClient() as unknown as LooseClient).from("collaboration_organizations").select("id,name,slug,logo_path").in("name", wanted);
    if (error) console.warn("[agreements] organisation logos unavailable:", error.message);
    for (const org of (data ?? []) as Organization[]) saved.set(org.name.toLowerCase(), reportLogo(org.logo_path));
  }
  return wanted.flatMap((name, index) => {
    const logo = (index === 0 ? uploaded : null) ?? saved.get(name.toLowerCase()) ?? null;
    return logo ? [{ name, logo }] : [];
  });
}

/** The PDF of an agreement: the text that applies now or, on request, the text as it was signed. */
export async function agreementPdf(agreement: DigitalAgreementRow, version: "current" | "original" = "current"): Promise<{ filename: string; pdf: Buffer }> {
  const isOriginal = version === "original" && agreement.amendments?.length > 0;
  const row = isOriginal ? originalVersion(agreement) : agreement;
  const pdf = await generateAgreementPdf({
    referenceCode: row.reference_code,
    title: row.title,
    eyebrow: row.eyebrow,
    subtitle: row.subtitle,
    effectiveDate: row.effective_date,
    durationLabel: row.duration_label,
    recipientName: row.recipient_name,
    recipientRole: row.recipient_role,
    recipientOrg: row.recipient_org,
    recipientEmail: row.recipient_email,
    cscSignatoryName: row.csc_signatory_name,
    cscSignatoryRole: row.csc_signatory_role,
    sections: row.sections,
    status: row.status,
    issuedAt: row.issued_at,
    signedName: row.signed_name,
    signedEmail: row.signed_email,
    signedRole: row.signed_role,
    signedOrg: row.signed_org,
    signedAt: row.signed_at,
    acceptedSections: row.accepted_sections,
    documentHash: row.document_hash,
    amendments: (row.amendments ?? []).map((a) => ({ number: a.number, amendedAt: a.amended_at, confirmedBy: a.confirmed_by, changes: a.changes, replacedHash: a.previous.document_hash })),
    supersededAt: isOriginal ? agreement.amendments[0].amended_at : null,
    event: row.agreement_type === "event_collaboration" && row.form_data?.eventName
      ? { name: row.form_data.eventName, date: row.form_data.eventDate ?? "", venue: row.form_data.eventVenue ?? "" }
      : null,
    partnerLogos: await partnerLogos(row),
  });
  return { filename: `${row.reference_code}${isOriginal ? "-original" : ""}.pdf`, pdf };
}

/** "Vikash Saravanan" becomes "V****h S.": enough to recognise a person, not enough to collect names. */
export function maskName(name: string | null | undefined): string | null {
  const [first, ...rest] = (name ?? "").trim().split(/\s+/).filter(Boolean);
  if (!first) return null;
  const hidden = first.length <= 2 ? `${first[0]}*` : `${first[0]}${"*".repeat(Math.min(first.length - 2, 6))}${first.at(-1)}`;
  return rest.length ? `${hidden} ${rest.at(-1)![0].toUpperCase()}.` : hidden;
}

export interface VerifiedAgreement {
  reference: string;
  title: string;
  signedAt: string;
  signatory: string | null;
  organisation: string;
  /** "current": this is the text that applies now. "original": the text was changed later. */
  version: "current" | "original" | "earlier";
  /** When the text with this seal was made, for a text that was changed after signing. */
  amendedAt: string | null;
  /** When this text was replaced by a newer one. */
  replacedAt: string | null;
}

/** Looks up a seal code among all signed agreements and checks that the stored text still gives this code. */
export async function findAgreementBySeal(code: string): Promise<VerifiedAgreement | null> {
  if (!SEAL_CODE.test(code)) return null;
  const { data: current, error } = await agreementsTable().select("*").eq("status", "signed").eq("document_hash", code).maybeSingle();
  if (error) throw new Error(error.message);
  const describe = (row: DigitalAgreementRow, rest: Pick<VerifiedAgreement, "version" | "amendedAt" | "replacedAt">): VerifiedAgreement => ({
    reference: row.reference_code,
    title: row.title,
    signedAt: row.signed_at ?? "",
    signatory: maskName(row.signed_name),
    organisation: row.signed_org || row.recipient_org || "Coimbatore Startup Community",
    ...rest,
  });
  if (current) {
    const row = current as DigitalAgreementRow;
    if (!sealMatches(row)) return null;
    return describe(row, { version: "current", amendedAt: row.amendments?.at(-1)?.amended_at ?? null, replacedAt: null });
  }

  const { data: older, error: olderError } = await agreementsTable()
    .select("*")
    .eq("status", "signed")
    .contains("amendments", JSON.stringify([{ previous: { document_hash: code } }]))
    .maybeSingle();
  if (olderError) throw new Error(olderError.message);
  if (!older) return null;
  const row = older as DigitalAgreementRow;
  const index = row.amendments.findIndex((a) => a.previous.document_hash === code);
  const version = { ...row, ...row.amendments[index].previous, amendments: row.amendments.slice(0, index) };
  if (!sealMatches(version)) return null;
  return describe(version, { version: index === 0 ? "original" : "earlier", amendedAt: row.amendments[index - 1]?.amended_at ?? null, replacedAt: row.amendments[index].amended_at });
}
