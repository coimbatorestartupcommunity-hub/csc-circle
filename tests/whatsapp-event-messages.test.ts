import { describe, expect, it } from "vitest";
import { buildEventReminderMessage, buildRegistrationConfirmedMessage, maskEmail } from "../src/lib/notifications/whatsapp-event-messages";

const input = {
  name: "Priya Sharma",
  eventTitle: "Women Entrepreneurs Networking Meet",
  dateRange: "Sat, 19 Dec 2026 · 4:00 PM–7:00 PM IST",
  venue: "Living Room, Coimbatore",
  reference: "CSC-ABC123",
  email: "priya@example.com",
};

describe("WhatsApp event messages", () => {
  it("confirms the registration with details, reference and where the pass went", () => {
    const text = buildRegistrationConfirmedMessage(input);
    expect(text).toContain("Registration confirmed");
    expect(text).toContain("Hello *Priya Sharma*");
    expect(text).toContain("Women Entrepreneurs Networking Meet");
    expect(text).toContain("19 Dec 2026");
    expect(text).toContain("Living Room, Coimbatore");
    expect(text).toContain("CSC-ABC123");
    expect(text).toContain("p***@example.com");
    expect(text).not.toContain("priya@example.com");
    expect(text).toContain("Powered by Logic Intelligence Technologies");
    expect(text).not.toMatch(/[஀-௿]/);
  });

  it("points everyone to the same pass on the website, so the email, WhatsApp and website show one QR", () => {
    expect(buildRegistrationConfirmedMessage(input)).toContain("/profile/events");
    expect(buildRegistrationConfirmedMessage({ ...input, isMember: true })).toContain("/profile/events");
  });

  it("still reads well with missing details", () => {
    const text = buildRegistrationConfirmedMessage({});
    expect(text).toContain("Hello *there*");
    expect(text).toContain("emailed to you");
    expect(text).not.toContain("undefined");
    expect(text).not.toMatch(/\n{3,}/);
  });

  it("builds a reminder with the details and check-in advice", () => {
    const text = buildEventReminderMessage(input);
    expect(text).toContain("Reminder: Women Entrepreneurs Networking Meet");
    expect(text).toContain("Living Room, Coimbatore");
    expect(text).toContain("arrive about 10 minutes early");
    expect(text).not.toContain("undefined");
  });

  it("masks emails safely", () => {
    expect(maskEmail("priya@example.com")).toBe("p***@example.com");
    expect(maskEmail("")).toBe("");
    expect(maskEmail("not-an-email")).toBe("");
    expect(maskEmail(undefined)).toBe("");
  });
});
