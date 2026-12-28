// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const answers = vi.hoisted(() => ({ plans: [] as unknown[] | null, numbers: [] as unknown[] | null, other: {} as Record<string, unknown[]> }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => {
    const query = (data: unknown[] | null) => {
      const chain: Record<string, unknown> = { then: (done: (value: unknown) => unknown) => Promise.resolve({ data, error: data ? null : { message: "down" } }).then(done) };
      for (const key of ["select", "eq", "or", "is", "not", "lt", "gt", "gte", "order", "limit"]) chain[key] = () => chain;
      return chain;
    };
    return { from: (table: string) => query(table === "event_plans" ? answers.plans : (answers.other[table] ?? [])), rpc: () => query(answers.numbers) };
  },
}));

import { askLogic } from "@/lib/services/whatsapp-ai";
import { liveContentBlock } from "@/lib/services/whatsapp-live-content";

describe("what the WhatsApp assistant knows about the website", () => {
  beforeEach(() => { answers.plans = []; answers.other = {}; answers.numbers = [{ members: 102, events: 3, guests: 67, cities: 9 }]; });

  it("knows the real numbers", async () => {
    expect(await liveContentBlock()).toContain("102 active members, 3 events, 67 guests");
  });

  it("is told plainly when no date is confirmed, so that it does not list public holidays", async () => {
    expect(await liveContentBlock()).toMatch(/Confirmed dates, booking is not open yet: none yet\. Say so/);
  });

  it("names a confirmed date", async () => {
    answers.plans = [{ title: "Founders Evening", starts_at: "2027-01-30T12:30:00Z", place: "Coimbatore" }];
    expect(await liveContentBlock()).toContain("Founders Evening (30 Jan 2027, Coimbatore)");
  });

  it("says nothing about a part that could not be read", async () => {
    answers.plans = null; answers.numbers = null;
    const text = await liveContentBlock();
    expect(text).not.toContain("Confirmed dates");
    expect(text).not.toContain("active members");
    expect(text).toContain("Past events");
  });

  it("still has room for every fact and a note when the website is full", async () => {
    const soon = new Date(Date.now() + 7 * 86_400_000).toISOString();
    answers.plans = [1, 2, 3, 4].map((n) => ({ title: `Founders and Builders Networking Evening ${n}`, starts_at: soon, place: "KCT Tech Park, Coimbatore" }));
    answers.other = {
      events: [1, 2, 3].map((n) => ({ title: `Women Entrepreneurs Networking Meet ${n}`, slug: `women-entrepreneurs-networking-meet-${n}`, starts_at: soon, registration_state: "open", registration_deadline: null })),
      collaborations: [1, 2, 3, 4].map((n) => ({ title: `Collaboration with a College in Erode ${n}`, slug: "c", status: "completed" })),
      opportunities: [1, 2, 3, 4].map((n) => ({ title: `Frontend Developer Internship ${n}`, slug: "o", organization: "Example Technologies", deadline: null })),
      csc_agent_knowledge_documents: [{ title: "Membership card", content: "The membership card is on the profile page." }],
    };
    const fetchMock = vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ choices: [{ message: { content: "It is free." } }] }) }));
    vi.stubGlobal("fetch", fetchMock); vi.stubEnv("LOGIC_API_KEY", "test-key");
    await askLogic("919876543210", "Where is my membership card?");
    vi.unstubAllGlobals(); vi.unstubAllEnvs();
    const messages = JSON.parse((fetchMock.mock.calls as unknown as Array<[string, { body: string }]>)[0][1].body).messages as Array<{ content: string }>;
    const [system, question] = [messages[0].content, messages.at(-1)!.content];
    expect(system).toContain("WhatsApp: +1 555-823-1801.");
    expect(system).toContain("Community so far: 102 active members");
    expect(system).toContain("women-entrepreneurs-networking-meet-3");
    expect(system).toContain("The answer is short and starts with the answer itself.");
    expect(question).toContain("The membership card is on the profile page.");
    expect(system.length).toBeLessThanOrEqual(8000);
  });
});
