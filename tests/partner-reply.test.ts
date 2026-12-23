import { describe, expect, it } from "vitest";
import { partnerReply } from "@/lib/services/partner-reply";

describe("questions about the partner company", () => {
  it.each(["Can LIT build a website for my shop? price?", "What is Logic Intelligence Technologies?", "logic intelligence number kudunga", "lit company pathi sollu", "what is lit"])("sends '%s' to the company", (q) => {
    const reply = partnerReply(q, false);
    expect(reply).toContain("+91 75500 67712");
    expect(reply).toContain("hello@logicintelligencetechnologies.in");
  });
  it("names the digital partner", () => {
    expect(partnerReply("Who is your digital partner?", false)).toContain("Our digital partner is *Logic Intelligence Technologies*");
    expect(partnerReply("unga digital partner yaaru", true)).toContain("digital partner");
  });
  it.each(["Who is the CTO?", "Is Vikash from Logic Intelligence?", "The event was lit!", "membership fee?", "how to get my membership card"])("leaves '%s' to the CSC assistant", (q) => {
    expect(partnerReply(q, false)).toBeNull();
  });
});
