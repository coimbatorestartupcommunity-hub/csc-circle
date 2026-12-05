import { describe, it, expect } from "vitest";
import { rsvpSchema, reviewSchema } from "@/lib/validations/forms";
import { claimSchema, onboardingStep2Schema } from "@/lib/validations/member";
import { memberStartupSchema } from "@/lib/validations/member-startup";
import { eventEditorSchema } from "@/lib/validations/admin";
import { communityUpdateSaveSchema, opportunitySaveSchema, resourceSaveSchema } from "@/lib/validations/cms";

describe("RSVP schema", () => {
  const valid = {
    fullName: "Demo Member",
    startup: "Sample Startup",
    whatsapp: "+91 90000 00000",
    email: "a@example.com",
    eventId: "e1",
    goal: "Networking" as const,
    consent: true as const,
  };
  it("accepts a complete RSVP", () => {
    expect(rsvpSchema.safeParse(valid).success).toBe(true);
  });
  it("requires consent and a valid email", () => {
    expect(rsvpSchema.safeParse({ ...valid, consent: false }).success).toBe(false);
    expect(rsvpSchema.safeParse({ ...valid, email: "nope" }).success).toBe(false);
  });
});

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

describe("community update schema", () => {
  const valid = {
    slug: "community-builder-recap", title: "Community builder recap", category: "Event Highlights" as const,
    summary: "A summary of an approved CSC event recap.", body: "A complete community article with approved details and useful context for members.",
    publicationConsent: true, gallery: [{ path: "updates-media/11111111-1111-4111-8111-111111111111.webp", alt: "Founders at the community event" }],
  };
  it("accepts approved content and media metadata", () => {
    expect(communityUpdateSaveSchema.safeParse(valid).success).toBe(true);
  });
  it("rejects invalid slugs, unsupported categories and images without alt text", () => {
    expect(communityUpdateSaveSchema.safeParse({ ...valid, slug: "Unsafe slug" }).success).toBe(false);
    expect(communityUpdateSaveSchema.safeParse({ ...valid, category: "Made up category" }).success).toBe(false);
    expect(communityUpdateSaveSchema.safeParse({ ...valid, gallery: [{ path: valid.gallery[0].path, alt: "" }] }).success).toBe(false);
  });
});

describe("resource save schema (full-content publishing)", () => {
  const handbook = {
    slug: "the-ai-economy-handbook",
    title: "The AI Economy Handbook",
    category: "Technology",
    resourceType: "document" as const,
    summary: "A 178-page practical handbook exploring AI, employment and income resilience.",
    description: "Full handbook description. ".repeat(120).trim(),
    tags: ["Artificial Intelligence", "AI Economy", "Future of Work", "Employment", "Career Development",
      "Future-Ready Skills", "Financial Literacy", "Financial Resilience", "Entrepreneurship", "Startup Ecosystem",
      "Business Resilience", "Business Continuity", "Income Security", "AI Agents", "Robotics",
      "Economic Transformation", "Job Market", "Business Strategy", "Customer Acquisition", "Personal Finance",
      "Startup Founders", "MSMEs", "India", "Coimbatore Startup Community", "Logic Intelligence Technologies", "CSC Circle"],
    audience: "Students, professionals, founders, MSMEs and educators.",
    externalUrl: "https://",
    sourceUrl: "https://",
    sourceOrganization: "Coimbatore Startup Community (CSC) × Logic Intelligence Technologies (LIT)",
    author: "Coimbatore Startup Community & Logic Intelligence Technologies",
    license: "Collaborative publication. ".repeat(14).trim(),
    attribution: "Collaborative educational publication with institutional acknowledgments. ".repeat(7).trim(),
    publicationConsent: true,
  };

  it("accepts the complete handbook payload without forcing content cuts", () => {
    expect(handbook.tags).toHaveLength(26);
    expect(handbook.license.length).toBeGreaterThan(300);
    expect(handbook.attribution.length).toBeGreaterThan(400);
    const parsed = resourceSaveSchema.safeParse(handbook);
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.externalUrl).toBeNull();
      expect(parsed.data.sourceUrl).toBeNull();
      expect(parsed.data.tags).toHaveLength(26);
    }
  });

  it("still rejects genuinely invalid URLs and oversized payloads", () => {
    expect(resourceSaveSchema.safeParse({ ...handbook, externalUrl: "javascript:alert(1)" }).success).toBe(false);
    expect(resourceSaveSchema.safeParse({ ...handbook, sourceUrl: "notaurl" }).success).toBe(false);
    expect(resourceSaveSchema.safeParse({ ...handbook, tags: Array.from({ length: 31 }, (_, i) => `tag-${i}`) }).success).toBe(false);
    expect(resourceSaveSchema.safeParse({ ...handbook, license: "L".repeat(2001) }).success).toBe(false);
    expect(resourceSaveSchema.safeParse({ ...handbook, attribution: "A".repeat(2001) }).success).toBe(false);
  });

  it("forgives a bare scheme placeholder on opportunity URLs too", () => {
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

    it("an online-checkout event publishes without any UPI details and stays rsvp-mode", () => {
      const result = eventEditorSchema.safeParse({ ...paid, paymentGateway: "cashfree" as const });
      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.paymentGateway).toBe("cashfree");
        expect(result.data.registrationMode).toBe("rsvp");
        expect(result.data.pricePerAttendee).toBe("799");
        expect(result.data.upiVpa).toBe("");
        expect(result.data.upiQrPath).toBe("");
      }
    });

    it("an online-checkout event still needs a positive price", () => {
      expect(eventEditorSchema.safeParse({ ...paid, paymentGateway: "cashfree" as const, pricePerAttendee: "0" }).success).toBe(false);
    });

    it("a manual UPI event still requires the UPI details to publish", () => {
      const missing = eventEditorSchema.safeParse({ ...paid, paymentGateway: "upi" as const });
      expect(missing.success).toBe(false);
      const ok = eventEditorSchema.safeParse({
        ...paid, paymentGateway: "upi" as const, upiVpa: "club@bank", upiPayeeName: "CSC",
        upiQrPath: "event-upi-qr/11111111-1111-4111-8111-111111111111.webp",
      });
      expect(ok.success).toBe(true);
      if (ok.success) expect(ok.data.registrationMode).toBe("paid_upi");
    });

    it("defaults to the manual UPI flow when no gateway is given", () => {
      const result = eventEditorSchema.safeParse({ ...paid, upiVpa: "club@bank", upiPayeeName: "CSC", upiQrPath: "event-upi-qr/11111111-1111-4111-8111-111111111111.webp" });
      expect(result.success).toBe(true);
      if (result.success) expect(result.data.paymentGateway).toBe("upi");
    });
  });
});
