import "server-only";
import { createHash } from "node:crypto";
import type { AgreementSection } from "@/lib/agreements/templates";

export interface AgreementSealInput {
  referenceCode: string;
  agreementType: string;
  title: string;
  recipientEmail: string;
  effectiveDate: string;
  sections: AgreementSection[];
  signedName?: string | null;
  signedAt?: string | null;
  /** Only for a text that was changed after signing: which change it is, when, and the seal it replaced. */
  amendment?: { number: number; amendedAt: string; replaces: string };
}

/** The SHA-256 seal of an agreement. The same content always gives the same seal, so a stored text can be checked again. */
export function computeAgreementHash(input: AgreementSealInput): string {
  const iso = (value: string) => new Date(value).toISOString();
  const canonical = JSON.stringify({
    referenceCode: input.referenceCode,
    agreementType: input.agreementType,
    title: input.title,
    recipientEmail: input.recipientEmail.toLowerCase().trim(),
    effectiveDate: input.effectiveDate,
    // The order in which the database returns the parts of a section. Changing it would change every seal.
    sections: input.sections.map(({ clauses, heading }) => ({ clauses, heading })),
    signedName: input.signedName ?? null,
    signedAt: input.signedAt ? iso(input.signedAt) : null,
    ...(input.amendment ? { amendment: { number: input.amendment.number, amendedAt: iso(input.amendment.amendedAt), replaces: input.amendment.replaces } } : {}),
  });
  return createHash("sha256").update(canonical).digest("hex");
}
