import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import {
  answerFeaturedEventQuestion,
  featuredEventHighlight,
  featuredEventInvite,
  featuredEventPromptSection,
  isFeaturedEventActive,
  featuredEventAgendaMessage,
  FEATURED_EVENT_AGENDA,
} from "../src/lib/services/featured-event";

const before = new Date("2026-12-10T09:00:00+05:30");
const after = new Date("2026-12-19T19:30:00+05:30");

describe("featured event knowledge", () => {
  it("is active until the event ends and hidden afterwards", () => {
    expect(isFeaturedEventActive(before)).toBe(true);
    expect(isFeaturedEventActive(after)).toBe(false);
    expect(featuredEventHighlight("en", after)).toEqual([]);
    expect(featuredEventPromptSection(after)).toBe("");
    expect(answerFeaturedEventQuestion("tell me about the women networking meet", "en", after)).toBeNull();
  });

  it("states only confirmed facts, in English", () => {
    const text = featuredEventHighlight("en", before).join("\n");
    expect(text).toContain("Women Entrepreneurs Networking Meet");
    expect(text).toContain("₹799");
    expect(text).toContain("Living Room, Coimbatore");
    expect(text).toContain("/events/women-entrepreneurs-networking-meet");
  });

  it("answers in English or Tanglish (Roman letters) and never in Tamil script, even when asked in Tamil", () => {
    const tamil = /[\u0B80-\u0BFF]/;
    const en = answerFeaturedEventQuestion("women event price", "en", before) ?? "";
    const tanglish = answerFeaturedEventQuestion("rotaract event epdi register panradhu", "tanglish", before) ?? "";
    expect(en).toContain("Organised by");
    expect(tanglish).toContain("Register panna:");
    expect(tanglish).toContain("₹799");
    const all = [en, tanglish, featuredEventHighlight("en", before).join("\n"), featuredEventHighlight("tanglish", before).join("\n"), featuredEventPromptSection(before)].join("\n");
    expect(all).not.toMatch(tamil);
    expect(featuredEventPromptSection(before)).toMatch(/Never use Tamil script/);
  });

  it("tells the AI not to invent unannounced details", () => {
    const prompt = featuredEventPromptSection(before);
    expect(prompt).toMatch(/Never invent details/);
    expect(prompt).toMatch(/refunds/);
    expect(prompt).toContain("Rotaract Club of Coimbatore Texcity");
    expect(prompt).toContain("She Builds Coimbatore");
  });

  it("answers event questions deterministically and says what is not announced", () => {
    const en = answerFeaturedEventQuestion("What is the Rotaract women's event price?", "en", before)!;
    expect(en).toContain("₹799");
    expect(en).toMatch(/not been announced/);
    expect(en).toContain("Powered by Logic Intelligence Technologies");
    expect(answerFeaturedEventQuestion("how do I get a membership card", "en", before)).toBeNull();
  });
});

describe("featuredEventInvite", () => {
  const before = new Date("2026-12-10T10:00:00+05:30");
  const after = new Date("2026-12-20T10:00:00+05:30");

  it("pitches the event with a clear one-word next step while it is open", () => {
    const text = featuredEventInvite("en", before).join("\n");
    expect(text).toContain("Will you be joining us?");
    expect(text).toContain("Reply *BOOK* to reserve your seat");
    expect(text).toContain("Living Room, Coimbatore");
  });

  it("is available in Tanglish and never uses Tamil script", () => {
    const text = [featuredEventInvite("en", before), featuredEventInvite("tanglish", before)].flat().join("\n");
    expect(featuredEventInvite("tanglish", before).join("\n")).toContain("*BOOK*");
    expect(text).not.toMatch(/[\u0B80-\u0BFF]/);
  });

  it("disappears once the event is over", () => {
    expect(featuredEventInvite("en", after)).toEqual([]);
  });

  it("gives the full confirmed agenda on request, in English and Tanglish, never in Tamil script", () => {
    expect(FEATURED_EVENT_AGENDA).toHaveLength(23);
    expect(FEATURED_EVENT_AGENDA[0]).toEqual(["4:00 – 4:05 PM", "Welcome Address & Welcome Drinks"]);
    expect(FEATURED_EVENT_AGENDA.at(-1)).toEqual(["6:45 – 7:00 PM", "Group Photography & Gift Hamper Distribution"]);
    for (const ask of ["agenda", "What is the agenda for the women event?", "event schedule please", "Rotaract meet timeline"]) {
      const text = answerFeaturedEventQuestion(ask, "en", before) ?? "";
      expect(text, ask).toContain("Snack Break (Spring Rolls / Podi Idly)");
      expect(text, ask).toContain("Vote of Thanks");
    }
    const tanglish = featuredEventAgendaMessage("tanglish");
    expect(tanglish).toContain("Register panna:");
    expect(`${tanglish}${featuredEventAgendaMessage("en")}`).not.toMatch(/[\u0B80-\u0BFF]/);
    expect(featuredEventPromptSection(before)).toContain("Open Networking Discussion");
    expect(answerFeaturedEventQuestion("agenda", "en", after)).toBeNull();
    expect(answerFeaturedEventQuestion("how do I get a membership card", "en", before)).toBeNull();
  });
});
