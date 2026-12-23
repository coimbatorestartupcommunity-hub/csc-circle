import { describe, expect, it } from "vitest";
import { cleanProposalTitle, stripProposalContact } from "../src/lib/proposals";

describe("contact details of proposals never reach public pages", () => {
  it("keeps only the outline of an event proposal", () => {
    const text = "[COMMUNITY EVENT PROPOSAL - EVT-1]\n\nOrganizer: A\nEmail: a@example.com\nPhone/WhatsApp: 9000000000\n\nOutline & Agenda:\nA founder meetup.\n\nSupport Requested from CSC:\nVenue";
    expect(stripProposalContact(text)).toBe("A founder meetup.");
  });
  it("keeps only the content of a resource", () => {
    const text = "### Contributor & Context\n- Email: a@example.com | Phone: 9000000000\n\n### Resource Content & Playbook\nHow to price.";
    expect(stripProposalContact(text)).toBe("How to price.");
  });
  it("removes the contact block of a collaboration", () => {
    expect(stripProposalContact("### Why\nBecause.\n\n### Contact Information\n- Phone: 9000000000")).toBe("### Why\nBecause.");
  });
  it("leaves normal text alone and cleans titles", () => {
    expect(stripProposalContact("A normal story.")).toBe("A normal story.");
    expect(stripProposalContact(null)).toBe("");
    expect(cleanProposalTitle("[Proposal] Demo Day", "x")).toBe("Demo Day");
  });
});
