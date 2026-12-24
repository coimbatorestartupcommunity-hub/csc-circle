import { beforeEach, describe, expect, it, vi } from "vitest";

const { template, text, approved, updates, inserts, recent } = vi.hoisted(() => ({
  template: vi.fn(), text: vi.fn(), approved: vi.fn(), updates: [] as Record<string, unknown>[], inserts: [] as Record<string, unknown>[], recent: { rows: [] as unknown[] },
}));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/whatsapp/sending", () => ({ WHATSAPP_SENDING_ENABLED: true }));
vi.mock("@/lib/services/whatsapp-gateway", () => ({ isTemplateApproved: approved, sendWhatsAppTemplate: template, sendWhatsAppTextMessage: text }));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: () => {
      const search = { eq: () => search, gte: () => search, limit: async () => ({ data: recent.rows, error: null }) };
      return {
        select: () => search,
        insert: (row: Record<string, unknown>) => { inserts.push(row); return { select: () => ({ single: async () => ({ data: { id: "m1" }, error: null }) }) }; },
        update: (row: Record<string, unknown>) => { updates.push(row); return { eq: async () => ({ error: null }) }; },
      };
    },
  }),
}));

import { enqueueWhatsAppNotification, resendWhatsAppMessage } from "../src/lib/notifications/whatsapp-outbox";

const row = (payload: unknown, type = "EventReminder") => ({ id: "m1", recipient_phone: "919876500001", message_type: type, message_payload: payload, attempts: 1 });

beforeEach(() => {
  vi.clearAllMocks();
  updates.length = inserts.length = recent.rows.length = 0;
  approved.mockResolvedValue(true);
  template.mockResolvedValue({ success: true, messageId: "wamid.2" });
  text.mockResolvedValue({ success: true, messageId: "wamid.3" });
});

describe("sending a stored message again", () => {
  it("uses the approved template of the first attempt", async () => {
    await enqueueWhatsAppNotification({ recipientPhone: "9876500001", text: "Your ticket", messageType: "EventConfirmed", templateName: "csc_event_pass_qr", templateVariables: ["Sample", "Meetup"], templateHeaderImageUrl: "https://example.test/qr.png" });
    const first = template.mock.calls[0][0];
    expect(await resendWhatsAppMessage(row(inserts[0].message_payload, "EventConfirmed"))).toBeNull();
    expect(template.mock.calls[1][0]).toEqual(first);
    expect(updates.at(-1)).toMatchObject({ status: "accepted_by_gateway", openwa_message_id: "wamid.2", last_error_message: null, attempts: 2 });
    expect(text).not.toHaveBeenCalled();
  });

  it("never stores a one-time code with its template", async () => {
    await enqueueWhatsAppNotification({ recipientPhone: "9876500001", text: "code", messageType: "phone_login_otp", templateName: "csc_login_otp", templateVariables: ["123456"], templateButtonParameter: "123456" });
    expect(inserts[0].message_payload).not.toHaveProperty("template");
  });

  it("does not send plain text to a person without an open chat, and says why", async () => {
    expect(await resendWhatsAppMessage(row({ text: "Hello" }))).toContain("has not messaged us in the last 24 hours");
    expect(text).not.toHaveBeenCalled();
    expect(updates.at(-1)).toMatchObject({ status: "cancelled", last_error_code: "NO_OPEN_CHAT" });
    recent.rows.push({ id: "inbound" });
    expect(await resendWhatsAppMessage(row({ text: "Hello" }))).toBeNull();
    expect(text).toHaveBeenCalledTimes(1);
  });

  it("refuses codes, received messages and empty messages", async () => {
    for (const type of ["phone_login_otp", "phone_login_otp_widget", "auth_security_code", "inbound_user_message"]) {
      expect(await resendWhatsAppMessage(row({ text: "123456" }, type)), type).toContain("cannot be sent again");
    }
    expect(await resendWhatsAppMessage(row({ text: " " }))).toContain("cannot be sent again");
    expect(await resendWhatsAppMessage(row(null))).toContain("cannot be sent again");
    expect(template).not.toHaveBeenCalled();
    expect(text).not.toHaveBeenCalled();
    expect(updates).toEqual([]);
  });
});
