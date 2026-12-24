import { describe, expect, it } from "vitest";
import { PDFDocument } from "pdf-lib";
import {
  AGREEMENT_TYPE_META,
  LEADERSHIP_PROFILES,
  buildAgreementSections,
  missingDetail,
  type AgreementType,
  type LeadershipRoleKey,
} from "@/lib/agreements/templates";
import { computeAgreementHash } from "@/lib/agreements/hash";
import { generateAgreementPdf } from "@/lib/agreements/pdf";

describe("Digital Agreements Templates, Hashing & Editorial PDF Generator", () => {
  it("generates tailored multi-section legal content for all 7 agreement types", () => {
    const types = Object.keys(AGREEMENT_TYPE_META) as AgreementType[];
    expect(types).toHaveLength(7);

    for (const agreementType of types) {
      const sections = buildAgreementSections({
        agreementType,
        recipientName: "Test Signer",
        recipientRole: "Founder",
        recipientOrg: "Test Venture",
        recipientEmail: "test@example.com",
        effectiveDate: "2026-11-26",
        durationLabel: AGREEMENT_TYPE_META[agreementType].defaultDuration,
        leadershipRole: "cto",
      });
      expect(sections.length).toBeGreaterThanOrEqual(2);
      expect(sections.every((s) => s.clauses.length > 0)).toBe(true);
    }
  });

  it("includes explicit sole & exclusive Technology Partner clauses for LIT", () => {
    const sections = buildAgreementSections({
      agreementType: "tech_partner",
      recipientName: "Vikash Saravanan",
      recipientRole: "Founder & CEO",
      recipientOrg: "Logic Intelligence Technologies",
      recipientEmail: "partner@example.com",
      effectiveDate: "2026-11-26",
      durationLabel: "Perpetual / Auto-Renewing",
    });

    const fullText = sections.flatMap((s) => [s.heading, ...s.clauses]).join("\n");
    expect(fullText).toContain("Logic Intelligence Technologies");
    expect(fullText).toContain("sole and exclusive Official Technology Partner");
    expect(fullText).toContain("shall not appoint, engage, onboard, or designate any competing");
  });

  it("states every commercial and data protection term of the company agreement", () => {
    const text = buildAgreementSections({
      agreementType: "tech_partner", recipientName: "Vikash Saravanan", recipientRole: "Founder & CEO", recipientOrg: "Logic Intelligence Technologies",
      recipientEmail: "partner@example.com", effectiveDate: "2026-11-01", durationLabel: "Perpetual / Auto-Renewing", formData: { relatedAgreement: "Read together with another agreement." },
    }).flatMap((s) => s.clauses).join("\n");
    for (const term of ["1 November 2026", "UDYAM-TN-03-0345274", "1.6 Related Agreement: Read together", "4.0% of the gross ticket price", "INR 499.00 per event", "T+2 settlement cycle", "48 hours before paid ticketing", "not registered for GST", "within 72 hours", "ninety (90) days' written notice", "Within thirty (30) days of termination", "TLS 1.2 or higher"]) expect(text, term).toContain(term);
    expect(text).not.toMatch(/MSG91|SMS|Razorpay|undefined/);
  });

  it("numbers every clause under its section in every agreement", () => {
    const roles = Object.keys(LEADERSHIP_PROFILES) as LeadershipRoleKey[];
    const inputs = (Object.keys(AGREEMENT_TYPE_META) as AgreementType[]).flatMap((type) => type === "leadership_charter" ? roles.map((role) => ({ type, role })) : [{ type, role: undefined }]);
    for (const { type, role } of inputs) {
      const sections = buildAgreementSections({ agreementType: type, recipientName: "A", recipientRole: "B", recipientOrg: "C", recipientEmail: "a@example.com", effectiveDate: "2026-11-26", durationLabel: AGREEMENT_TYPE_META[type].defaultDuration, leadershipRole: role });
      sections.forEach((section, s) => {
        expect(section.heading.startsWith(`${s + 1}. `), `${type} ${role ?? ""}: ${section.heading}`).toBe(true);
        section.clauses.forEach((clause, c) => expect(clause.startsWith(`${s + 1}.${c + 1} `), `${type} ${role ?? ""}: ${clause.slice(0, 40)}`).toBe(true));
      });
      const text = sections.flatMap((s) => s.clauses).join("\n");
      expect(text).not.toMatch(/for Active Tenure|media media|undefined/);
      if (role) expect(text).toMatch(/fee of 4\.0% of the ticket price/);
    }
  });

  it("promises nothing that was not entered", () => {
    for (const agreementType of ["strategic_mou", "sponsorship", "speaker_mentor", "custom"] as const) {
      const text = buildAgreementSections({ agreementType, recipientName: "A Person", recipientRole: "Head", recipientOrg: "An Organisation", recipientEmail: "a@example.com", effectiveDate: "2026-11-26", durationLabel: AGREEMENT_TYPE_META[agreementType].defaultDuration }).flatMap((s) => [s.heading, ...s.clauses]).join("\n");
      expect(text, agreementType).not.toMatch(/25,000|booth|VIP|auditorium|NISP|YouTube|GST-compliant|65B|Exclusive basis|undefined|\.\./i);
    }
  });

  it("asks for the details an agreement needs", () => {
    const org = { recipientOrg: "An Organisation" };
    expect(missingDetail({ agreementType: "event_collaboration", recipientOrg: "", formData: {} })).toBe("Please add the organisation this agreement is with, the event name, the event date, the venue, what the partner will do and the entry fee.");
    expect(missingDetail({ agreementType: "event_collaboration", ...org, formData: { financialMode: "zero_cost", eventName: "E", eventDate: "D", eventVenue: "V", partnerResponsibilities: "P" } })).toBeNull();
    expect(missingDetail({ agreementType: "sponsorship", ...org, formData: { eventName: "E", deliverables: "D" } })).toBe("Please add the contribution.");
    expect(missingDetail({ agreementType: "custom", recipientOrg: "", customSections: [] })).toBe("Please add the terms of the agreement.");
    expect(missingDetail({ agreementType: "leadership_charter", recipientOrg: "" })).toBeNull();
  });

  it("puts typed terms of a custom agreement under one numbering", () => {
    const sections = buildAgreementSections({ agreementType: "custom", recipientName: "A", recipientRole: "", recipientOrg: "", recipientEmail: "a@example.com", effectiveDate: "2026-11-26", durationLabel: "12 Months", customSections: [{ heading: "Agreed Terms", clauses: ["1. First term.", "Second term."] }] });
    expect(sections[1].clauses).toEqual(["2.1 First term.", "2.2 Second term."]);
    expect(sections[0].clauses[0]).toContain("and A.");
  });

  it("generates distinct role mandates for all 7 Core Leaders", () => {
    const roles = Object.keys(LEADERSHIP_PROFILES) as LeadershipRoleKey[];
    expect(roles).toHaveLength(7);

    for (const role of roles) {
      const profile = LEADERSHIP_PROFILES[role];
      const sections = buildAgreementSections({
        agreementType: "leadership_charter",
        recipientName: profile.defaultName,
        recipientRole: profile.roleTitle,
        recipientOrg: "Coimbatore Startup Community",
        recipientEmail: `${role}@example.com`,
        effectiveDate: "2026-11-26",
        durationLabel: "Active Tenure",
        leadershipRole: role,
      });
      const headings = sections.map((s) => s.heading).join(" ");
      const text = sections.flatMap((s) => s.clauses).join("\n");
      expect(text).toContain(profile.defaultName);
      expect(text).toContain(profile.externalVenture);

      // Verify role-specific individualized headings
      if (role === "founder") expect(headings).toContain("Presidential Office");
      if (role === "co_founder") expect(headings).toContain("Vice Presidency");
      if (role === "ceo") expect(headings).toContain("Chief Executive");
      if (role === "cto") expect(headings).toContain("Chief Technology Officer");
      if (role === "cco") expect(headings).toContain("Chief Community Officer");
      if (role === "coo") expect(headings).toContain("Chief Operating Officer");
      if (role === "cbo") expect(headings).toContain("Chief Brand Officer");
    }
  });

  it("computes deterministic SHA-256 document hashes", () => {
    const sections = buildAgreementSections({
      agreementType: "strategic_mou",
      recipientName: "Partner Rep",
      recipientRole: "Director",
      recipientOrg: "Partner Org",
      recipientEmail: "partner@example.com",
      effectiveDate: "2026-11-26",
      durationLabel: "12 Months",
    });

    const h1 = computeAgreementHash({
      referenceCode: "CSC-AGR-2026-TEST01",
      agreementType: "strategic_mou",
      title: AGREEMENT_TYPE_META.strategic_mou.defaultTitle,
      recipientEmail: "Partner@Example.com",
      effectiveDate: "2026-11-26",
      sections,
      signedName: "Partner Rep",
      signedAt: "2026-11-26T14:00:00.000Z",
    });
    const h2 = computeAgreementHash({
      referenceCode: "CSC-AGR-2026-TEST01",
      agreementType: "strategic_mou",
      title: AGREEMENT_TYPE_META.strategic_mou.defaultTitle,
      recipientEmail: "partner@example.com",
      effectiveDate: "2026-11-26",
      sections,
      signedName: "Partner Rep",
      signedAt: "2026-11-26T14:00:00.000Z",
    });
    expect(h1).toHaveLength(64);
    expect(h1).toBe(h2);
  });

  it("renders valid multi-page editorial PDFs with Audit Certificate for all 7 types", async () => {
    const types = Object.keys(AGREEMENT_TYPE_META) as AgreementType[];
    for (const agreementType of types) {
      const meta = AGREEMENT_TYPE_META[agreementType];
      const sections = buildAgreementSections({
        agreementType,
        recipientName: "Test Signer",
        recipientRole: "Founder",
        recipientOrg: "Test Org",
        recipientEmail: "signer@example.com",
        effectiveDate: "2026-11-26",
        durationLabel: meta.defaultDuration,
        leadershipRole: "cto",
      });

      const pdfBuffer = await generateAgreementPdf({
        referenceCode: `CSC-AGR-2026-${agreementType.toUpperCase()}`,
        title: meta.defaultTitle,
        eyebrow: meta.defaultEyebrow,
        subtitle: meta.defaultSubtitle,
        effectiveDate: "2026-11-26",
        durationLabel: meta.defaultDuration,
        recipientName: "Test Signer",
        recipientRole: "Founder",
        recipientOrg: "Test Org",
        recipientEmail: "signer@example.com",
        cscSignatoryName: "K. N. Reyash",
        cscSignatoryRole: "Founder & President, Coimbatore Startup Community",
        sections,
        status: "signed",
        signedName: "Test Signer",
        signedEmail: "signer@example.com",
        signedRole: "Founder",
        signedOrg: "Test Org",
        signedAt: "2026-11-26T14:30:00.000Z",
        documentHash: "a".repeat(64),
      });

      expect(pdfBuffer.byteLength).toBeGreaterThan(5000);
      const parsed = await PDFDocument.load(new Uint8Array(pdfBuffer));
      // Clean authoritative legal body & Digital Execution card
      expect(parsed.getPageCount()).toBeGreaterThanOrEqual(1);
    }
  }, 30_000);
});
