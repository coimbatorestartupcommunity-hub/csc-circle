import { describe, expect, it } from "vitest";
import { buildAgreementSections } from "@/lib/agreements/templates";
import { generateAgreementPdf } from "@/lib/agreements/pdf";
import { PDFDocument } from "pdf-lib";

const base = {
  agreementType: "event_collaboration" as const,
  recipientName: "Sample Partner",
  recipientRole: "President",
  recipientOrg: "Rotaract Club of Coimbatore Texcity",
  recipientEmail: "partner@example.com",
  durationLabel: "Event term",
};

describe("agreement wording and PDF", () => {
  it("prints the effective date as a long date inside clause text", () => {
    const text = JSON.stringify(buildAgreementSections({ ...base, effectiveDate: "2026-12-04" }));
    expect(text).toContain("4 December 2026");
    expect(text).not.toContain("2026-12-04");
  });

  it("leaves a non-ISO effective date unchanged", () => {
    const text = JSON.stringify(buildAgreementSections({ ...base, effectiveDate: "the Event Date" }));
    expect(text).toContain("the Event Date");
  });

  it("renders draft and signed PDFs, the signed one with its certificate", async () => {
    const sections = buildAgreementSections({ ...base, effectiveDate: "2026-12-04" });
    const common = {
      referenceCode: "CSC-AGR-2026-0001", title: "Event Collaboration", eyebrow: "Event", subtitle: "Pact", effectiveDate: "2026-12-04",
      durationLabel: "Event term", recipientName: base.recipientName, recipientRole: base.recipientRole, recipientOrg: base.recipientOrg,
      recipientEmail: base.recipientEmail, cscSignatoryName: "K. N. Reyash", cscSignatoryRole: "Founder & President, Coimbatore Startup Community", sections,
    };
    const draft = await PDFDocument.load(new Uint8Array(await generateAgreementPdf({ ...common, status: "draft" })));
    const signed = await PDFDocument.load(new Uint8Array(await generateAgreementPdf({
      ...common, status: "signed", signedName: "Sample Partner", signedEmail: base.recipientEmail, signedRole: "President",
      signedOrg: base.recipientOrg, signedAt: "2026-12-05T09:30:00.000Z", documentHash: "a".repeat(64),
    })));
    expect(draft.getPageCount()).toBeGreaterThan(1);
    // The certificate needs room, but never more than one page.
    expect(signed.getPageCount() - draft.getPageCount()).toBeGreaterThanOrEqual(0);
    expect(signed.getPageCount() - draft.getPageCount()).toBeLessThanOrEqual(1);
  }, 60_000);
});
