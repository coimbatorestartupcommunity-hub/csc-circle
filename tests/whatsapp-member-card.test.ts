import { describe, expect, it } from "vitest";
import { formatMemberCardReply } from "../src/lib/services/whatsapp-member-card";

describe("membership card on WhatsApp", () => {
  it("shows the real member ID and status", () => {
    const text = formatMemberCardReply({ state: "active", fullName: "Priya Sharma", memberNumber: "CSC-2026-000042" }, false);
    expect(text).toContain("*Name:* Priya Sharma");
    expect(text).toContain("*Member ID:* CSC-2026-000042");
    expect(text).toContain("/profile/id-card");
  });
  it("invites people without a membership to join, and never claims a card exists", () => {
    const text = formatMemberCardReply({ state: "none" }, false);
    expect(text).toContain("No membership found");
    expect(text).toContain("/membership");
  });
  it.each(["pending", "inactive", "hidden", "unknown"] as const)("has no code-like characters (%s)", (state) => {
    for (const tanglish of [true, false]) expect(formatMemberCardReply({ state, fullName: "A B", memberNumber: "" } as never, tanglish)).not.toMatch(/[<>—➡👉]/u);
  });
});
