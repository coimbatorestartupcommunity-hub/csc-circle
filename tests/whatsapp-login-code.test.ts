import { beforeEach, describe, expect, it, vi } from "vitest";

const sendPhoneOtp = vi.fn();
const getWhatsAppLockConfig = vi.fn();
const sendMsg91WhatsAppTextMessage = vi.fn().mockResolvedValue({ success: true, message: "queued" });

vi.mock("../src/lib/auth/phone-auth", () => ({ sendPhoneOtp: (...a: unknown[]) => sendPhoneOtp(...a) }));
vi.mock("../src/lib/services/system-settings", () => ({ getWhatsAppLockConfig: () => getWhatsAppLockConfig() }));
vi.mock("../src/lib/services/msg91", () => ({
  sendMsg91WhatsAppTextMessage: (...a: unknown[]) => sendMsg91WhatsAppTextMessage(...a),
}));
vi.mock("../src/lib/supabase/admin", () => ({
  createAdminClient: vi.fn().mockReturnValue({ from: vi.fn().mockReturnValue({ insert: vi.fn().mockResolvedValue({ data: null, error: null }) }) }),
}));

import { LOGIN_COMMAND, handleWhatsAppLoginRequest } from "../src/lib/services/whatsapp-login-code";
import { routeInboundWhatsAppMessage } from "../src/lib/services/whatsapp-inbound-router";

let counter = 0;
/** A fresh number per test so the 30 second throttle never leaks between tests. */
function freshPhone() {
  counter += 1;
  return `91900000${String(counter).padStart(4, "0")}`;
}

beforeEach(() => {
  sendPhoneOtp.mockReset();
  sendMsg91WhatsAppTextMessage.mockClear();
  getWhatsAppLockConfig.mockResolvedValue({ locked: false, unlockEpochMs: 0, reason: "" });
});

describe("WhatsApp-started login", () => {
  it("recognises the login messages and nothing else", () => {
    for (const ok of ["LOGIN", "login", " Log in ", "sign in", "OTP", "login code"]) expect(LOGIN_COMMAND.test(ok.trim())).toBe(true);
    for (const no of ["hi", "how do I login to the website", "book 1", "otp please help me", "events"]) expect(LOGIN_COMMAND.test(no)).toBe(false);
  });

  it("sends the code to the sender's own number and adds no second message", async () => {
    sendPhoneOtp.mockResolvedValue({ success: true, phone: "x", whatsappDelivered: true });
    const phone = freshPhone();
    const out = await handleWhatsAppLoginRequest(phone);
    expect(sendPhoneOtp).toHaveBeenCalledWith({ phone, channel: "whatsapp" });
    expect(out.sendReply).toBe(false);
  });

  it("tells the person plainly when the code could not be delivered", async () => {
    sendPhoneOtp.mockResolvedValue({ success: true, phone: "x", whatsappDelivered: false });
    const out = await handleWhatsAppLoginRequest(freshPhone());
    expect(out.sendReply).toBe(true);
    expect(out.replyText).toContain("could not send your login code");
    expect(out.replyText).not.toMatch(/[஀-௿]/);
  });

  it("throttles a second request within 30 seconds", async () => {
    sendPhoneOtp.mockResolvedValue({ success: true, phone: "x", whatsappDelivered: true });
    const phone = freshPhone();
    await handleWhatsAppLoginRequest(phone);
    const second = await handleWhatsAppLoginRequest(phone);
    expect(sendPhoneOtp).toHaveBeenCalledTimes(1);
    expect(second.sendReply).toBe(true);
    expect(second.replyText).toContain("A code was just sent");
  });

  it("does not send a code during a maintenance pause", async () => {
    getWhatsAppLockConfig.mockResolvedValue({ locked: true, unlockEpochMs: Date.now() + 60_000, reason: "Scheduled maintenance." });
    const out = await handleWhatsAppLoginRequest(freshPhone());
    expect(sendPhoneOtp).not.toHaveBeenCalled();
    expect(out.replyText).toContain("Scheduled maintenance.");
  });

  it("is wired into the inbound router as the LOGIN command", async () => {
    sendPhoneOtp.mockResolvedValue({ success: true, phone: "x", whatsappDelivered: true });
    const res = await routeInboundWhatsAppMessage({ phone: freshPhone(), text: "LOGIN" });
    expect(res.handled).toBe(true);
    expect(res.command).toBe("LOGIN");
    expect(sendPhoneOtp).toHaveBeenCalledTimes(1);
    // The code message is the reply, so the router sends nothing extra.
    expect(sendMsg91WhatsAppTextMessage).not.toHaveBeenCalled();
  });
});
