import { describe, expect, it } from "vitest";
import { buildAgreementSections } from "../src/lib/agreements/templates";

const sections = buildAgreementSections({
  agreementType: "event_collaboration",
  recipientName: "Sample President",
  recipientRole: "President",
  recipientOrg: "Rotaract Club of Coimbatore Texcity",
  recipientEmail: "partner@example.com",
  effectiveDate: "2026-12-04",
  durationLabel: "Event Term",
  formData: {
    eventName: "Women Entrepreneurs Networking Meet",
    eventDate: "19 December 2026 (Saturday), 4:00 PM to 7:00 PM IST",
    eventVenue: "Living Room, Coimbatore",
    entryFee: "INR 799, food included,",
    otherOrganisers: "She Builds Coimbatore",
    partnerResponsibilities: "Co-promotion and volunteers.",
  },
});
const text = sections.flatMap((s) => [s.heading, ...s.clauses]).join("\n");

describe("event collaboration agreement", () => {
  it("has thirteen numbered sections", () => {
    expect(sections.map((s) => s.heading.split(".")[0])).toEqual(Array.from({ length: 13 }, (_, i) => String(i + 1)));
  });

  it("numbers every clause under its section, with no gaps or duplicates", () => {
    for (const section of sections) {
      const n = section.heading.split(".")[0];
      section.clauses.forEach((clause, index) => {
        expect(clause.startsWith(`${n}.${index + 1} `), `${n}.${index + 1} in "${section.heading}"`).toBe(true);
      });
    }
  });

  it("covers the money mechanics: budget, receipts, report, settlement, taxes and refunds", () => {
    expect(text).toMatch(/Approved Budget & Receipts/);
    expect(text).toMatch(/receipt \(PDF or clear photograph\)/);
    expect(text).toMatch(/Final Financial Report & Settlement/);
    expect(text).toMatch(/seven \(7\) business days/);
    expect(text).toMatch(/Attendee Refunds/);
    expect(text).toMatch(/No Side Promises/);
  });

  it("names all organisers and states the shares and the order of the calculation", () => {
    expect(text).toContain("Net event revenue is shared equally, one-third (33.33%) each, between Coimbatore Startup Community, Rotaract Club of Coimbatore Texcity and She Builds Coimbatore.");
    expect(text).toMatch(/total ticket receipts, less refunds, less the payment gateway and platform processing fee of 4\.0%.*less taxes and charges of the payment gateway.*less the net event expenses/);
    expect(text).toContain("the three organising parties, namely");
    expect(text).not.toContain("remaining co-organiser");
  });

  it("fits two and four organisers, another split and a free event", () => {
    const terms = (formData: Record<string, string>) =>
      buildAgreementSections({ agreementType: "event_collaboration", recipientName: "P", recipientRole: "Head", recipientOrg: "Partner One", recipientEmail: "p@example.com", effectiveDate: "2026-12-04", durationLabel: "Event Term", formData }).flatMap((s) => s.clauses).join("\n");
    expect(terms({})).toContain("shared equally, one-half (50%) each, between Coimbatore Startup Community and Partner One.");
    expect(terms({ otherOrganisers: "Partner Two, Partner Three" })).toContain("one part in four (25.00%) each, between Coimbatore Startup Community, Partner One, Partner Two and Partner Three.");
    expect(terms({ revenueSplit: "custom" })).toContain("as they have agreed in writing");
    const free = terms({ financialMode: "zero_cost", financialTerms: "Each party pays its own costs" });
    expect(free).toContain("there is no ticket revenue to share. Each party pays its own costs. If the organisers later");
  });

  it("includes the legal protections a professional agreement needs", () => {
    for (const phrase of [
      "Authority to Sign", "Limited Logo Licence", "Photography & Recording", "Confidential Information",
      "Notice & Cure", "Arbitration and Conciliation Act, 1996", "Entire Agreement", "Severability", "Notices", "Counterparts", "Stamp Duty",
    ]) {
      expect(text, phrase).toContain(phrase);
    }
  });

  it("invents nothing when a detail is not known, and mentions Rotary rules only to a Rotary club", () => {
    const other = buildAgreementSections({ agreementType: "event_collaboration", recipientName: "P", recipientRole: "Head", recipientOrg: "Partner One", recipientEmail: "p@example.com", effectiveDate: "2026-12-04", durationLabel: "Event Term", formData: {} }).flatMap((s) => s.clauses).join("\n");
    expect(other).toContain("Date and time: to be confirmed in writing. Venue: to be confirmed in writing.");
    expect(other).not.toMatch(/Rota|projection screens|4 December 2026\. Venue/);
    expect(text).toContain("for a Rotaract club, its club board");
  });

  it("protects assigned tasks from being cut out", () => {
    expect(text).toMatch(/shall not be reassigned, reduced or withdrawn without the prior written consent/);
  });

  it("fills in the partner and the event, and leaves no template placeholders or Tamil script", () => {
    expect(text).toContain("Rotaract Club of Coimbatore Texcity");
    expect(text).toContain("Women Entrepreneurs Networking Meet");
    expect(text).toContain("partner@example.com");
    expect(text).not.toMatch(/undefined|\[object|\$\{/);
    expect(text).not.toMatch(/[஀-௿]/);
  });

  it("makes arbitration consistent with the courts clause", () => {
    expect(text).toContain("subject to Clause 12.4");
    expect(text).toContain("seat at Coimbatore");
  });
});
