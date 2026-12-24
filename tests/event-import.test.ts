import { describe, expect, it } from "vitest";
import { parseGoogleFormCsv, validateGoogleFormResponse } from "@/lib/import/google-form-csv";

describe("Google Form CSV imports", () => {
  const csv = `Timestamp,Email Address,Full Name,WhatsApp / Mobile Number,Organization / Company / College Name,Your Current Role,Number of Attendees (Including Yourself),Full Names of Additional Attendees,How Did You Hear About This Event?,Total Amount Paid (₹),UPI Transaction ID / Reference Number,Upload Payment Screenshot (a Google Drive URL)\n"10/20/2026 10:12:00",person@example.com,"Person, One",+91 90000 00000,"Startup,\n Co.","Startup Founder / Co-Founder",2,"Guest One",Instagram,"₹360.00",UPI-123,"https://drive.google.com/file/d/abc/view"`;

  it("maps the Google Form headers and parses quoted commas and embedded newlines", () => {
    const [row] = parseGoogleFormCsv(csv);
    expect(row.email).toBe("person@example.com");
    expect(row.fullName).toBe("Person, One");
    expect(row.organization).toBe("Startup,\n Co.");
    expect(row.attendeeCount).toBe(2);
    expect(row.additionalAttendeeNames).toBe("Guest One");
    expect(row.amountPaid).toBe(360);
    expect(row.paymentScreenshotUrl).toContain("drive.google.com");
    expect(validateGoogleFormResponse(row, { maxAttendees: 10, pricePerAttendee: 180 })).toEqual([]);
  });

  it("rejects malformed, over-limit, and mismatched payment responses", () => {
    const [row] = parseGoogleFormCsv(csv);
    expect(validateGoogleFormResponse({ ...row, email: "bad", attendeeCount: 12, amountPaid: 10 }, { maxAttendees: 10, pricePerAttendee: 180 }).length).toBeGreaterThan(0);
    expect(() => parseGoogleFormCsv('Email Address,Full Name\n"unfinished,Person')).toThrow();
  });
});
