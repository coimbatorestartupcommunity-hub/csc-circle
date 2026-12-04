import { describe, expect, it } from "vitest";
import { containsTamilScript, isAcceptableAgentReply } from "../src/lib/services/agent-language";
import { detectLanguage } from "../src/lib/services/whatsapp-inbound-router";

describe("agent language policy: English and Tanglish only", () => {
  it("detects Tamil script", () => {
    expect(containsTamilScript("வணக்கம்")).toBe(true);
    expect(containsTamilScript("Vanakkam bro, event epdi register panradhu?")).toBe(false);
  });

  it("rejects AI replies containing Tamil script, accepts English and Tanglish", () => {
    expect(isAcceptableAgentReply("Event is on 19 December.")).toBe(true);
    expect(isAcceptableAgentReply("Event 19 December-la nadakkum, register pannunga.")).toBe(true);
    expect(isAcceptableAgentReply("நிகழ்வு 19 டிசம்பர்")).toBe(false);
    expect(isAcceptableAgentReply("Event: நிகழ்வு")).toBe(false);
    expect(isAcceptableAgentReply("   ")).toBe(false);
    expect(isAcceptableAgentReply(undefined)).toBe(false);
  });

  it("answers Tamil-script input in Tanglish", () => {
    expect(detectLanguage("அடுத்த ஈவென்ட் எப்போ நடக்கும்?")).toBe("tanglish");
    expect(detectLanguage("What is the next event?")).toBe("en");
  });
});
