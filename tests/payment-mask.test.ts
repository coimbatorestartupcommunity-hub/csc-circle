import { describe, expect, it } from "vitest";
import { maskEmail, maskPhone, prettyRole } from "../src/lib/payments/mask";

describe("payment page masking", () => {
  it("keeps the first letters and the domain of an email", () => {
    expect(maskEmail("priya.sharma@example.com")).toMatch(/^pr\u2022{10}@example\.com$/);
    expect(maskEmail("a@b.co")).toBe("a•••@b.co");
    expect(maskEmail("not-an-email")).not.toContain("not-an-email");
  });

  it("keeps only the last four digits of a phone number", () => {
    expect(maskPhone("+919876543210")).toBe("+91 •••••• 3210");
    expect(maskPhone("9876543210")).toBe("•••••• 3210");
    expect(maskPhone("123")).not.toContain("123");
  });

  it("turns role codes into readable labels", () => {
    expect(prettyRole("startup_founder")).toBe("Startup Founder");
    expect(prettyRole("Investor")).toBe("Investor");
  });
});
