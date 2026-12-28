// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const rows = vi.hoisted(() => ({ history: [] as unknown[] }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: (table: string) => {
      const chain: Record<string, unknown> = {};
      for (const k of ["select", "eq", "or", "in", "gte", "order"]) chain[k] = () => chain;
      chain.limit = async () => ({ data: table === "whatsapp_message_outbox" ? [...rows.history] : [], error: null });
      return chain;
    },
  }),
}));

import { asksForOtherWork, askLogic, hasUnsupportedClaim, repairBold } from "@/lib/services/whatsapp-ai";
import { formatForWhatsApp } from "@/lib/notifications/whatsapp-outbox";

const fetchMock = vi.fn();
const reply = (content: string, ok = true) => ({ ok, status: ok ? 200 : 503, json: async () => ({ choices: [{ message: { content } }] }) });

beforeEach(() => {
  vi.stubGlobal("fetch", fetchMock);
  vi.stubEnv("LOGIC_API_KEY", "test-key");
  rows.history = [];
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  fetchMock.mockReset();
});

describe("assistant answers from the Logic API", () => {
  it("sends only fields the API accepts, with the earlier chat and the question once", async () => {
    rows.history = [
      { message_type: "inbound_user_message", message_payload: { text: "and the CEO?" } },
      { message_type: "inbound_ai_reply", message_payload: { text: "The CTO is *Vikash Saravanan*." } },
      { message_type: "inbound_user_message", message_payload: { text: "Who is the CTO?" } },
    ];
    fetchMock.mockResolvedValue(reply("The CEO is **Mirra Mahendran**."));
    expect(await askLogic("919876543210", "and the CEO?")).toContain("Mirra");
    const body = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(Object.keys(body).sort()).toEqual(["max_tokens", "messages", "model", "web_search"]);
    expect(body.messages.map((x: { role: string }) => x.role)).toEqual(["system", "user", "assistant", "user"]);
    expect(body.messages[0].content.length).toBeLessThanOrEqual(8000);
    expect(body.messages[0].content).toContain("Mirra Mahendran");
  });

  it("returns null without a key, on an error, or for a Tamil script answer, so the fixed answers are used", async () => {
    fetchMock.mockResolvedValue(reply("", false));
    expect(await askLogic("919876543210", "hi")).toBeNull();
    fetchMock.mockResolvedValue(reply("வணக்கம்"));
    expect(await askLogic("919876543210", "hi")).toBeNull();
    fetchMock.mockClear();
    vi.stubEnv("LOGIC_API_KEY", "");
    expect(await askLogic("919876543210", "hi")).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("keeps the space between bold words and repairs special hyphens in links", () => {
    expect(formatForWhatsApp("**Membership** is **free**: https://example.com/id\u2011card")).toBe("*Membership* is *free*: https://example.com/id-card");
  });

  it("turns markdown into WhatsApp formatting", () => {
    const out = formatForWhatsApp("## **Events**\n- **Date**: Sunday\n- [Register](https://example.com/e)");
    expect(out).toContain("*Events*");
    expect(out).toContain("• *Date*: Sunday");
    expect(out).toContain("Register: https://example.com/e");
    expect(out).not.toMatch(/\*\*|##|\]\(/);
  });
});

describe("made-up prices and links", () => {
  const source = "Fee ₹1,499. Links: https://csc.example/events | https://csc.example/privacy";
  it("accepts what is in the instructions", () => {
    expect(hasUnsupportedClaim("The fee is *₹1499*: https://csc.example/events.", source)).toBe(false);
  });
  it("rejects prices and links that are not", () => {
    expect(hasUnsupportedClaim("From ₹25,000", source)).toBe(true);
    expect(hasUnsupportedClaim("Only ₹149", source)).toBe(true);
    expect(hasUnsupportedClaim("See https://csc.example/services/shop", source)).toBe(true);
  });
  it("asks once more and then gives up", async () => {
    fetchMock.mockReset();
    fetchMock.mockResolvedValue(reply("Websites start at ₹25,000."));
    expect(await askLogic("919876543210", "website price?")).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});

describe("bold marks in answers", () => {
  it("removes marks that would show as stars and keeps correct ones", async () => {
    const { repairBold } = await import("../src/lib/services/whatsapp-ai");
    expect(repairBold("To get a refund, *cancel at least*48 hours*before the event*.")).toBe("To get a refund, cancel at least 48 hours before the event.");
    expect(repairBold("Refunds take **5 to 7 business days**.")).toBe("Refunds take *5 to 7 business days*.");
    expect(repairBold("• *CSC CONNECT*: over")).toBe("• *CSC CONNECT*: over");
  });
});

describe("the look of an answer", () => {
  it("keeps bold words, and repairs bold inside bold", () => {
    expect(repairBold("*No fixed price\u2014send *PARTNER* or *SPONSOR* here.*")).toBe("No fixed price, send *PARTNER* or *SPONSOR* here.");
    expect(repairBold("Send *BOOK* or *PASS*.")).toBe("Send *BOOK* or *PASS*.");
    expect(repairBold("*One line in bold*")).toBe("*One line in bold*");
    expect(repairBold("Form: *https://csc.example/collaborations* and *Sponsor*")).toBe("Form: https://csc.example/collaborations and *Sponsor*");
    expect(repairBold("*Digital partner*: LIT \u2013 WhatsApp, 10\u201312 am, \u2248 three, co\u2011founder")).toBe("*Digital partner*: LIT, WhatsApp, 10-12 am, about three, co-founder");
  });
  it("does no homework and writes no code, but still answers members", async () => {
    for (const question of ["write python code for sorting", "Give me an essay about AI", "solve my homework please", "create a html page program"]) expect(asksForOtherWork(question), question).toBe(true);
    for (const question of ["I need a login code", "create an event with you", "Need a developer who can write code for my startup", "What is the event story?", "How do I get the QR code"]) expect(asksForOtherWork(question), question).toBe(false);
    expect(await askLogic("919876543210", "write python code for sorting")).toMatch(/only help with \*CSC Circle\*/);
    expect(fetchMock).not.toHaveBeenCalled();
    fetchMock.mockResolvedValueOnce(reply("```python\nprint(1)\n```")).mockResolvedValueOnce(reply("Our next event is on the events page."));
    expect(await askLogic("919876543210", "sort something for me")).toBe("Our next event is on the events page.");
  });
});
