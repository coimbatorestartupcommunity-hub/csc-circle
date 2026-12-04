import { describe, expect, it } from "vitest";
import { buildAgreementSections } from "../src/lib/agreements/templates";

const sections = buildAgreementSections({
  agreementType: "event_collaboration",
  recipientName: "Prabhajani",
  recipientRole: "President",
  recipientOrg: "Rotaract Club of Coimbatore Texcity",
  recipientEmail: "rotaractctbetexcity@gmail.com",
  effectiveDate: "4 Dec 2026",
  durationLabel: "Event Term",
  formData: {
    eventName: "Women Entrepreneurs Networking Meetup",
    eventDate: "19 December 2026 (Saturday), 4:00 PM to 7:00 PM IST",
    eventVenue: "Living Room, Coimbatore",
    financialTerms: "Entry fee is INR 799 per attendee. Net revenue is shared equally, one-third (33.3%) each.",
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

  it("includes the legal protections a professional agreement needs", () => {
    for (const phrase of [
      "Authority to Sign", "Limited Logo Licence", "Photography & Recording", "Confidential Information",
      "Notice & Cure", "Arbitration and Conciliation Act, 1996", "Entire Agreement", "Severability", "Notices", "Counterparts", "Stamp Duty",
    ]) {
      expect(text, phrase).toContain(phrase);
    }
  });

  it("protects assigned tasks from being cut out", () => {
    expect(text).toMatch(/shall not be reassigned, reduced or withdrawn without the prior written consent/);
  });

  it("fills in the partner and the event, and leaves no template placeholders or Tamil script", () => {
    expect(text).toContain("Rotaract Club of Coimbatore Texcity");
    expect(text).toContain("Women Entrepreneurs Networking Meetup");
    expect(text).toContain("rotaractctbetexcity@gmail.com");
    expect(text).not.toMatch(/undefined|\[object|\$\{/);
    expect(text).not.toMatch(/[஀-௿]/);
  });

  it("makes arbitration consistent with the courts clause", () => {
    expect(text).toContain("subject to Clause 12.4");
    expect(text).toContain("seat at Coimbatore");
  });
});
