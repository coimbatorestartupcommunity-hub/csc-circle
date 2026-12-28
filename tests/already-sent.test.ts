// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const open = vi.hoisted(() => ({ proposal: vi.fn(), message: vi.fn(), save: vi.fn(async () => "new"), insert: vi.fn(() => ({ select: () => ({ maybeSingle: async () => ({ data: { id: "e1" }, error: null }) }) })), alert: vi.fn(async () => ({ success: true })) }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/services/already-sent", async (original) => ({ ...(await original<object>()), hasOpenProposal: open.proposal, sameContactMessage: open.message }));
vi.mock("@/lib/services/contact-messages", () => ({ saveContactMessage: open.save }));
vi.mock("@/lib/services/team-alerts", () => ({ dispatchTeamWhatsAppAlert: open.alert }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ from: () => ({ insert: open.insert }) }) }));
vi.mock("@/lib/notifications/schedule", () => ({ scheduleNotificationDelivery: vi.fn() }));
vi.mock("@/lib/rate-limit", () => ({ clientIp: () => "1", rateLimit: () => ({ allowed: true, remaining: 1, resetAt: 0 }), rateLimitHeaders: () => ({}) }));

import { exactly } from "@/lib/services/already-sent";
import { POST as contact } from "@/app/api/contact/route";
import { POST as proposeEvent } from "@/app/api/events/propose/route";

const post = (body: object) => new Request("http://localhost/x", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
const event = { organizerName: "Asha Devi", email: "asha@example.com", phone: "9876543210", title: "Founder breakfast", category: "Meetup", format: "In person", description: "A breakfast for founders." };
const message = { name: "Asha Devi", phone: "9876543210", inquiry: "Where is the next meeting?", whatsappConsent: true };

describe("the same request is taken only once", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    open.proposal.mockResolvedValue(false);
    open.message.mockResolvedValue(null);
  });

  it("saves the first ones", async () => {
    expect((await proposeEvent(post(event))).status).toBe(200);
    expect((await contact(post(message))).status).toBe(202);
    expect([open.insert, open.save].map((f) => f.mock.calls.length)).toEqual([1, 1]);
  });

  it("answers the second ones without saving or telling the team again", async () => {
    open.proposal.mockResolvedValue(true);
    open.message.mockResolvedValue("old");
    const answers = [await proposeEvent(post(event)), await contact(post(message))];
    expect(answers.map((a) => a.status)).toEqual([409, 202]);
    for (const answer of answers) expect((await answer.json()).already).toBe(true);
    for (const f of [open.insert, open.save, open.alert]) expect(f).not.toHaveBeenCalled();
  });

  it("does not save when the earlier requests cannot be read", async () => {
    open.proposal.mockRejectedValue(new Error("no connection"));
    expect((await proposeEvent(post(event))).status).toBe(503);
    expect(open.insert).not.toHaveBeenCalled();
  });

  it("looks for exactly the text that was typed", () => {
    expect(exactly(" 100%_a\\b ")).toBe("100\\%\\_a\\\\b");
  });
});
