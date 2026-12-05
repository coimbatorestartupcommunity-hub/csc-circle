import { describe, expect, it, vi } from "vitest";

const enqueue = vi.fn();
vi.mock("server-only", () => ({}));
vi.mock("@/lib/notifications/whatsapp-outbox", () => ({
  enqueueWhatsAppNotification: (...a: unknown[]) => enqueue(...a),
  normalizePhoneForWhatsApp: (p: string) => ({ e164: `91${p.replace(/\D/g, "").slice(-10)}`, chatId: "x" }),
}));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({ from: () => ({ insert: async () => ({ error: null }), select: () => ({ or: () => ({ maybeSingle: async () => ({ data: null }) }) }) }) }),
}));
const widgetSend = vi.fn();
vi.mock("@/lib/auth/phone-otp-widget", () => ({
  sendOtpViaWidget: (...a: unknown[]) => widgetSend(...a),
  verifyOtpViaWidget: async () => false,
}));
vi.mock("@/lib/notifications/security-code-email", () => ({ sendSecurityCodeEmail: vi.fn() }), { });

import { sendPhoneOtp } from "../src/lib/auth/phone-auth";

describe("WhatsApp login code", () => {
  it("asks for the approved authentication template and carries the code in the button too", async () => {
    enqueue.mockResolvedValue({ success: true, delivered: true });
    const res = await sendPhoneOtp({ phone: "9342877474", channel: "whatsapp" });
    expect(res.whatsappDelivered).toBe(true);
    const arg = enqueue.mock.calls[0][0];
    expect(arg.templateName).toBe("csc_login_otp");
    expect(arg.templateButtonParameter).toBe(arg.templateVariables[0]);
    expect(arg.templateButtonParameter).toMatch(/^\d{6}$/);
  });

  it("reports when WhatsApp could not deliver, so the login screen can offer email", async () => {
    enqueue.mockResolvedValue({ success: true, delivered: false });
    const res = await sendPhoneOtp({ phone: "9342877474", channel: "whatsapp" });
    expect(res.whatsappDelivered).toBe(false);
  });

  it("uses MSG91's hosted OTP first and sends nothing else when it accepts", async () => {
    enqueue.mockClear();
    widgetSend.mockResolvedValueOnce(true);
    const res = await sendPhoneOtp({ phone: "9342877474", channel: "whatsapp" });
    expect(res.whatsappDelivered).toBe(true);
    expect(enqueue).not.toHaveBeenCalled();
  });

  it("falls back to our own WhatsApp message when MSG91's hosted OTP is unavailable", async () => {
    enqueue.mockClear();
    widgetSend.mockResolvedValueOnce(false);
    enqueue.mockResolvedValue({ success: true, delivered: true });
    const res = await sendPhoneOtp({ phone: "9342877474", channel: "whatsapp" });
    expect(res.whatsappDelivered).toBe(true);
    expect(enqueue).toHaveBeenCalledTimes(1);
  });
});
