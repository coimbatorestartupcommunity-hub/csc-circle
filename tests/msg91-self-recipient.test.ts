import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import {
  isSelfRecipient,
  sendMsg91WhatsAppTemplate,
  sendMsg91WhatsAppTextMessage,
  SELF_RECIPIENT_CODE,
} from "@/lib/services/msg91";

describe("self-recipient guard", () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    vi.stubEnv("MSG91_AUTH_KEY", "test-auth-key-1234567890");
    vi.stubEnv("MSG91_WHATSAPP_INTEGRATED_NUMBER", "917550067712");
    vi.stubGlobal("fetch", fetchMock);
    fetchMock.mockReset();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("recognises the sending number however it is written", () => {
    expect(isSelfRecipient("917550067712", "917550067712")).toBe(true);
    expect(isSelfRecipient("+91 75500 67712", "917550067712")).toBe(true);
    expect(isSelfRecipient("7550067712", "917550067712")).toBe(true);
  });

  it("does not flag other numbers or empty input", () => {
    expect(isSelfRecipient("919342877474", "917550067712")).toBe(false);
    expect(isSelfRecipient("", "")).toBe(false);
  });

  it("never calls MSG91 for a text message to the sending number", async () => {
    const res = await sendMsg91WhatsAppTextMessage({ recipientPhone: "917550067712", text: "hi" });
    expect(res.success).toBe(false);
    expect(res.code).toBe(SELF_RECIPIENT_CODE);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("never calls MSG91 for a template to the sending number", async () => {
    const res = await sendMsg91WhatsAppTemplate({ recipientPhone: "+917550067712", templateName: "csc_event_reminder" });
    expect(res.success).toBe(false);
    expect(res.code).toBe(SELF_RECIPIENT_CODE);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("still sends to a real recipient", async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ status: "success", data: { message_uuid: "abc" } }), { status: 200 }));
    const res = await sendMsg91WhatsAppTextMessage({ recipientPhone: "919342877474", text: "hi" });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(res.code).not.toBe(SELF_RECIPIENT_CODE);
  });
});
