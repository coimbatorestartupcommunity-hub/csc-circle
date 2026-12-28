import { describe, it, expect } from "vitest";
import { reviewSchema } from "@/lib/validations/forms";
import { claimSchema, onboardingStep2Schema } from "@/lib/validations/member";
import { memberStartupSchema } from "@/lib/validations/member-startup";
import { eventEditorSchema } from "@/lib/validations/admin";
import { opportunitySaveSchema } from "@/lib/validations/cms";

describe("review schema", () => {
  it("requires rating 1-5, text and consent", () => {
    expect(reviewSchema.safeParse({ rating: 5, review: "A".repeat(25), consent: true }).success).toBe(true);
    expect(reviewSchema.safeParse({ rating: 0, review: "A".repeat(25), consent: true }).success).toBe(false);
    expect(reviewSchema.safeParse({ rating: 5, review: "short", consent: true }).success).toBe(false);
    expect(reviewSchema.safeParse({ rating: 5, review: "A".repeat(25), consent: false }).success).toBe(false);
  });
});

describe("claim schema", () => {
  const valid = {
    fullName: "Demo Member",
    linkedAccountEmail: "a@example.com",
    applicantType: "new_applicant" as const,
    whatsapp: "+91 90000 00000",
    designation: "startup_founder",
    declarationAccurate: true as const,
  };
  it("accepts a valid claim", () => {
    expect(claimSchema.safeParse(valid).success).toBe(true);
  });
  it("requires the accuracy declaration", () => {
    expect(claimSchema.safeParse({ ...valid, declarationAccurate: false }).success).toBe(false);
  });
  it("requires a short custom category when Other is selected", () => {
    expect(claimSchema.safeParse({ ...valid, designation: "other", designationOther: "" }).success).toBe(false);
    expect(claimSchema.safeParse({ ...valid, designation: "other", designationOther: "Community Builder" }).success).toBe(true);
    expect(claimSchema.safeParse({ ...valid, designation: "other", designationOther: "x".repeat(31) }).success).toBe(false);
  });
});

describe("member designation onboarding", () => {
  it("requires a 2-30 character label only when Other is selected", () => {
    expect(onboardingStep2Schema.safeParse({ designations: ["other"], designationOther: "" }).success).toBe(false);
    expect(onboardingStep2Schema.safeParse({ designations: ["other"], designationOther: "Community Builder" }).success).toBe(true);
    expect(onboardingStep2Schema.safeParse({ designations: ["mentor"] }).success).toBe(true);
  });
});

describe("member startup schema", () => {
  const valid = {
    id: "11111111-1111-4111-8111-111111111111",
    name: "Northstar Robotics",
    slug: "northstar-robotics",
    industry: "Industrial automation and robotics",
    city: "Coimbatore",
    country: "India",
    description: "Building automation systems for small manufacturers.",
    website: "https://northstar.example",
    directoryImagePath: "abababab-abab-4bab-8bab-abababababab/11111111-1111-4111-8111-111111111111-directory-startup.webp",
    consent: true,
  };

  it("accepts a founder-entered industry instead of requiring a preset option", () => {
    expect(memberStartupSchema.safeParse(valid).success).toBe(true);
  });

  it("requires a readable industry value", () => {
    expect(memberStartupSchema.safeParse({ ...valid, industry: " " }).success).toBe(false);
  });

  it("requires a startup-specific directory image and rejects unsafe website schemes", () => {
    expect(memberStartupSchema.safeParse({ ...valid, directoryImagePath: "" }).success).toBe(false);
    expect(memberStartupSchema.safeParse({ ...valid, website: "javascript:alert(1)" }).success).toBe(false);
  });

  it("requires the owner to confirm publication consent", () => {
    expect(memberStartupSchema.safeParse({ ...valid, consent: false }).success).toBe(false);
  });
});

describe("opportunity save schema", () => {
  it("treats a bare https:// as an empty link, and refuses unsafe ones", () => {
    const base = {
      slug: "founder-office-hours", title: "Founder office hours", category: "Mentorship",
      description: "A complete opportunity description with enough detail to pass.",
      organization: "CSC", source: "Community board",
    };
    expect(opportunitySaveSchema.safeParse({ ...base, applicationUrl: "https://" }).success).toBe(true);
    expect(opportunitySaveSchema.safeParse({ ...base, applicationUrl: "javascript:alert(1)" }).success).toBe(false);
  });
});

describe("event editor schema", () => {
  const valid = {
    title: "Founder Meetup",
    slug: "founder-meetup",
    description: "A great meetup for founders.",
    category: "meetup" as const,
    date: "2026-12-01",
    startTime: "18:00",
    endTime: "20:00",
    format: "offline" as const,
    approvalMode: "automatic" as const,
    allowWaitlist: true,
    admission: "free" as const,
    currency: "INR",
    registrationMode: "rsvp" as const,
    maxAttendeesPerRegistration: 10,
    status: "draft" as const,
  };
  it("accepts a valid event", () => {
    expect(eventEditorSchema.safeParse(valid).success).toBe(true);
  });
  it("allows a text-only event and a validated uploaded 4:3 cover reference", () => {
    expect(eventEditorSchema.safeParse({ ...valid, coverImage: undefined }).success).toBe(true);
    expect(eventEditorSchema.safeParse({ ...valid, coverImage: "event-covers/11111111-1111-4111-8111-111111111111.webp" }).success).toBe(true);
    expect(eventEditorSchema.safeParse({ ...valid, coverImage: "javascript:alert(1)" }).success).toBe(false);
  });
  it("rejects an invalid slug", () => {
    expect(eventEditorSchema.safeParse({ ...valid, slug: "Not A Slug" }).success).toBe(false);
  });

  describe("paid events", () => {
    const paid = { ...valid, admission: "paid" as const, pricePerAttendee: "799", status: "published" as const };

    it("needs nothing but a price: every ticket is paid through Cashfree", () => {
      const result = eventEditorSchema.safeParse(paid);
      expect(result.success && result.data).toMatchObject({ paymentGateway: "cashfree", registrationMode: "rsvp", pricePerAttendee: "799", price: "799" });
      expect(eventEditorSchema.safeParse({ ...paid, pricePerAttendee: "0" }).success).toBe(false);
      expect(eventEditorSchema.safeParse({ ...paid, pricePerAttendee: "" }).success).toBe(false);
    });
  });
});
