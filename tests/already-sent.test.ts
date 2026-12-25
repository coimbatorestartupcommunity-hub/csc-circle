// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const open = vi.hoisted(() => ({ consultation: vi.fn(), proposal: vi.fn(), message: vi.fn(), save: vi.fn(async () => "new"), insert: vi.fn(() => ({ select: () => ({ maybeSingle: async () => ({ data: { id: "e1" }, error: null }) }) })), rpc: vi.fn(async () => ({ data: "CON-1", error: null })), alert: vi.fn(async () => ({ success: true })) }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/services/already-sent", async (original) => ({ ...(await original<object>()), hasOpenConsultation: open.consultation, hasOpenProposal: open.proposal, sameContactMessage: open.message }));
vi.mock("@/lib/services/contact-messages", () => ({ saveContactMessage: open.save }));
vi.mock("@/lib/services/team-alerts", () => ({ dispatchTeamWhatsAppAlert: open.alert }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ from: () => ({ insert: open.insert }) }) }));
vi.mock("@/lib/supabase/submissions", () => ({ createSubmissionClient: () => ({ rpc: open.rpc }) }));
vi.mock("@/lib/notifications/schedule", () => ({ scheduleNotificationDelivery: vi.fn() }));
vi.mock("@/lib/rate-limit", () => ({ clientIp: () => "1", rateLimit: () => ({ allowed: true, remaining: 1, resetAt: 0 }), rateLimitHeaders: () => ({}) }));

import { exactly, isOpenConsultation } from "@/lib/services/already-sent";
import { POST as contact } from "@/app/api/contact/route";
import { POST as consult } from "@/app/api/consultations/route";
import { POST as proposeEvent } from "@/app/api/events/propose/route";

const post = (body: object) => new Request("http://localhost/x", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
const request = { fullName: "Asha Devi", startup: "Asha Foods", whatsapp: "+91 98765 43210", email: "asha@example.com", challenge: "How do I find my first ten customers in Coimbatore?", consent: true };
const event = { organizerName: "Asha Devi", email: "asha@example.com", phone: "9876543210", title: "Founder breakfast", category: "Meetup", format: "In person", description: "A breakfast for founders." };
const message = { name: "Asha Devi", phone: "9876543210", inquiry: "Where is the next meeting?", whatsappConsent: true };

describe("the same request is taken only once", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    open.consultation.mockResolvedValue(false);
    open.proposal.mockResolvedValue(false);
    open.message.mockResolvedValue(null);
  });

  it("saves the first ones", async () => {
    expect((await consult(post(request))).status).toBe(200);
    expect((await proposeEvent(post(event))).status).toBe(200);
    expect((await contact(post(message))).status).toBe(202);
    expect([open.rpc, open.insert, open.save].map((f) => f.mock.calls.length)).toEqual([1, 1, 1]);
  });

  it("answers the second ones without saving or telling the team again", async () => {
    open.consultation.mockResolvedValue(true);
    open.proposal.mockResolvedValue(true);
    open.message.mockResolvedValue("old");
    const answers = [await consult(post(request)), await proposeEvent(post(event)), await contact(post(message))];
    expect(answers.map((a) => a.status)).toEqual([409, 409, 202]);
    for (const answer of answers) expect((await answer.json()).already).toBe(true);
    for (const f of [open.rpc, open.insert, open.save, open.alert]) expect(f).not.toHaveBeenCalled();
  });

  it("does not save when the earlier requests cannot be read", async () => {
    open.consultation.mockRejectedValue(new Error("no connection"));
    expect((await consult(post(request))).status).toBe(503);
    expect(open.rpc).not.toHaveBeenCalled();
  });

  it("opens the form again after the answer of the team or when the date is over", () => {
    const now = Date.parse("2026-12-26T00:00:00Z");
    for (const status of ["submitted", "under_review"]) expect(isOpenConsultation({ status, scheduled_at: null }, now)).toBe(true);
    for (const status of ["more_info_required", "approved", "completed", "declined", "cancelled"]) expect(isOpenConsultation({ status, scheduled_at: null }, now)).toBe(false);
    expect(isOpenConsultation({ status: "scheduled", scheduled_at: "2026-12-27T00:00:00Z" }, now)).toBe(true);
    expect(isOpenConsultation({ status: "scheduled", scheduled_at: "2026-12-25T00:00:00Z" }, now)).toBe(false);
  });

  it("looks for exactly the text that was typed", () => {
    expect(exactly(" 100%_a\\b ")).toBe("100\\%\\_a\\\\b");
  });
});
