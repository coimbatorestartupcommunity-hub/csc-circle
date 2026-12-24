import { beforeEach, describe, expect, it, vi } from "vitest";

const { enqueue, rpc, rows } = vi.hoisted(() => ({ enqueue: vi.fn(), rpc: vi.fn(), rows: {} as Record<string, unknown> }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/notifications/whatsapp-outbox", () => ({ CSC_WHATSAPP_FOOTER: "*Coimbatore Startup Community*", enqueueWhatsAppNotification: enqueue }));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    rpc,
    from: (table: string) => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: rows[table] ?? null, error: null }) }) }) }),
  }),
}));

import { answerSupportRequest, supportSender } from "../src/lib/services/support-requests";

const HOUR = 3_600_000;
const ago = (ms: number) => new Date(Date.now() - ms).toISOString();
const ID = "d0000000-0000-4000-8000-000000000009";

beforeEach(() => {
  vi.clearAllMocks();
  rows.csc_agent_support_tickets = { id: ID, sender_phone: "919876500001", user_id: "u1", status: "open", created_at: ago(50 * HOUR), conversation_history: [{ from: "person", text: "Hello", at: ago(HOUR) }] };
  rows.profiles = { full_name: "Sample Member" };
  enqueue.mockResolvedValue({ success: true, delivered: true, outboxId: "m1" });
  rpc.mockResolvedValue({ data: true, error: null });
});

describe("answering a support request", () => {
  it("sends the answer in the open chat and then saves it with the message", async () => {
    expect(await answerSupportRequest(ID, "Line one\nLine two", "Sample Admin")).toEqual({ error: null, message: "Your answer was sent on WhatsApp." });
    const sent = enqueue.mock.calls[0][0];
    expect(sent).toMatchObject({ recipientPhone: "919876500001", messageType: "support_reply", preferText: true, chatOpen: true, templateName: "csc_support_reply" });
    expect(sent.text).toContain("Line one\nLine two");
    // A template value with a line break is refused by WhatsApp.
    expect(sent.templateVariables).toEqual(["Sample Member", "Line one Line two"]);
    expect(rpc).toHaveBeenCalledWith("csc_save_support_reply", { p_request: ID, p_text: "Line one\nLine two", p_by: "Sample Admin", p_message: "m1" });
  });

  it("does not treat the chat as open when the person last wrote more than 24 hours ago", async () => {
    (rows.csc_agent_support_tickets as { conversation_history: unknown[] }).conversation_history = [{ from: "person", text: "Hello", at: ago(30 * HOUR) }, { from: "team", text: "Hi", at: ago(HOUR) }];
    await answerSupportRequest(ID, "Hello", "Sample Admin");
    expect(enqueue.mock.calls[0][0].chatOpen).toBe(false);
  });

  it("saves nothing when WhatsApp did not accept the answer, and gives the reason", async () => {
    for (const [code, text] of [["NO_OPEN_CHAT", "more than 24 hours ago"], ["PAUSED", "WhatsApp is paused"], ["131026", "Message undeliverable"]]) {
      enqueue.mockResolvedValueOnce({ success: true, delivered: false, outboxId: "m1", code, reason: "Message undeliverable" });
      vi.spyOn(console, "error").mockImplementation(() => undefined);
      const result = await answerSupportRequest(ID, "Hello", "Sample Admin");
      expect(result.error, code).toContain(text);
    }
    expect(rpc).not.toHaveBeenCalled();
  });

  it("warns against sending twice when the answer went out but was not saved", async () => {
    rpc.mockResolvedValueOnce({ data: null, error: { message: "connection lost" } });
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    expect((await answerSupportRequest(ID, "Hello", "Sample Admin")).error).toContain("do not send it again");
  });

  it("sends nothing for a finished or missing request", async () => {
    (rows.csc_agent_support_tickets as { status: string }).status = "resolved";
    expect(await answerSupportRequest(ID, "Hello", "Sample Admin")).toMatchObject({ status: 409 });
    rows.csc_agent_support_tickets = null;
    expect(await answerSupportRequest(ID, "Hello", "Sample Admin")).toMatchObject({ status: 404 });
    expect(enqueue).not.toHaveBeenCalled();
  });

  it("never shows the internal ID of a person who hides the number", () => {
    expect(supportSender("919876500001")).toBe("+91 98765 00001");
    expect(supportSender("IN.8246503aBc")).toBe("Number hidden");
  });
});
