import { describe, it, expect, vi, beforeEach } from "vitest";

// Mock Supabase admin
const mockProfiles = vi.fn().mockResolvedValue({ data: [], error: null });
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: vi.fn(() => ({
    from: vi.fn(() => ({
      select: vi.fn(() => ({
        or: mockProfiles,
      })),
      insert: vi.fn(() => ({
        select: vi.fn(() => ({
          single: vi.fn().mockResolvedValue({ data: { id: "test-outbox-id" }, error: null }),
        })),
      })),
    })),
  })),
}));

// Mock WhatsApp outbox enqueue
const mockEnqueueWhatsApp = vi.fn().mockResolvedValue({ success: true, outboxId: "outbox-123" });
vi.mock("@/lib/notifications/whatsapp-outbox", () => ({
  enqueueWhatsAppNotification: (...args: any[]) => mockEnqueueWhatsApp(...args),
  normalizePhoneForWhatsApp: (p: string) => {
    const cleaned = p.replace(/\D/g, "");
    const e164 = cleaned.length === 10 ? `91${cleaned}` : cleaned;
    return { e164, chatId: `${e164}@c.us` };
  },
}));

// Mock Email security code dispatch
const mockSendSecurityCodeEmail = vi.fn().mockResolvedValue(true);
vi.mock("@/lib/auth/security-code", () => ({
  sendSecurityCodeEmail: (...args: any[]) => mockSendSecurityCodeEmail(...args),
}));

// Mock Redis
vi.mock("@/lib/redis/config", () => ({
  isRedisEnabled: () => false,
}));
vi.mock("@/lib/redis/client", () => ({
  getRedisClient: () => null,
  withRedisTimeout: vi.fn(),
}));

import { sendPhoneOtp, verifyPhoneOtpCode } from "@/lib/auth/phone-auth";

describe("Phone OTP cooldown and per-channel delivery", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockProfiles.mockReset().mockResolvedValue({ data: [], error: null });
  });

  it("sends the WhatsApp channel to WhatsApp only, even when the profile has a linked email", async () => {
    mockProfiles.mockResolvedValueOnce({
      data: [{ email: "founder@coimbatore.in", full_name: "Founder User" }],
      error: null,
    });

    const res = await sendPhoneOtp({
      phone: "9342877474",
      channel: "whatsapp",
    });

    expect(res.success).toBe(true);
    expect(res.phone).toBe("919342877474");

    // WhatsApp dispatch carries the code.
    expect(mockEnqueueWhatsApp).toHaveBeenCalledTimes(1);
    const waArgs = mockEnqueueWhatsApp.mock.calls[0][0];
    expect(waArgs.recipientPhone).toBe("919342877474");
    expect(waArgs.text).toContain("CSC Circle Login Verification");
    const code = waArgs.templateVariables[0];
    expect(code).toMatch(/^\d{6}$/);

    // Channel separation: no email copy of a WhatsApp login code.
    expect(mockSendSecurityCodeEmail).not.toHaveBeenCalled();

    // The code that was sent verifies.
    expect(await verifyPhoneOtpCode("9342877474", code)).toBe(true);
  });

  it("sends the email channel to the linked profile email and not to WhatsApp", async () => {
    mockProfiles.mockResolvedValueOnce({
      data: [{ email: "founder@coimbatore.in", full_name: "Founder User" }],
      error: null,
    });

    const res = await sendPhoneOtp({
      phone: "9342877475",
      channel: "email",
    });

    expect(res.success).toBe(true);
    expect(mockEnqueueWhatsApp).not.toHaveBeenCalled();
    expect(mockSendSecurityCodeEmail).toHaveBeenCalledTimes(1);
    const emailArgs = mockSendSecurityCodeEmail.mock.calls[0][0];
    expect(emailArgs.email).toBe("founder@coimbatore.in");
    expect(emailArgs.name).toBe("Founder User");
    expect(emailArgs.code).toMatch(/^\d{6}$/);
    expect(await verifyPhoneOtpCode("9342877475", emailArgs.code)).toBe(true);
  });

  it("never sends a code to an address supplied by the caller", async () => {
    mockProfiles.mockResolvedValueOnce({ data: [{ email: "owner@coimbatore.in", full_name: "Owner" }], error: null });
    const options = { phone: "9342877476", channel: "email" as const, email: "attacker@example.com" };
    await sendPhoneOtp(options);
    expect(mockSendSecurityCodeEmail).toHaveBeenCalledTimes(1);
    expect(mockSendSecurityCodeEmail.mock.calls[0][0].email).toBe("owner@coimbatore.in");
  });

  it("sends nothing when no account email is linked to the number", async () => {
    mockProfiles.mockResolvedValueOnce({ data: [{ email: "phone_919342877477@login.csc.internal", full_name: null }], error: null });
    await sendPhoneOtp({ phone: "9342877477", channel: "email" });
    expect(mockSendSecurityCodeEmail).not.toHaveBeenCalled();
    expect(mockEnqueueWhatsApp).not.toHaveBeenCalled();
  });

  it("dispatches OTP only to WhatsApp if no member profile email is found", async () => {
    mockProfiles.mockResolvedValueOnce({
      data: [],
      error: null,
    });

    const res = await sendPhoneOtp({
      phone: "9876543210",
      channel: "whatsapp",
    });

    expect(res.success).toBe(true);
    expect(mockEnqueueWhatsApp).toHaveBeenCalledTimes(1);
    expect(mockSendSecurityCodeEmail).not.toHaveBeenCalled();
  });
});
