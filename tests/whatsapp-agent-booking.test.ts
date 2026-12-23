import { beforeEach, describe, expect, it, vi } from "vitest";
// The featured event ended on 19 Dec 2026; these tests describe the days before it.
vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-10T06:00:00Z") });

vi.mock("server-only", () => ({}));

const handleWhatsAppBooking = vi.fn();
vi.mock("../src/lib/services/whatsapp-booking", () => ({
  handleWhatsAppBooking: (...a: unknown[]) => handleWhatsAppBooking(...a),
}));
vi.mock("../src/lib/services/whatsapp-gateway", () => ({
  sendWhatsAppTextMessage: vi.fn().mockResolvedValue({ success: true, message: "queued" }),
}));
vi.mock("../src/lib/supabase/admin", () => ({
  createAdminClient: vi.fn().mockReturnValue({ from: vi.fn().mockReturnValue({ insert: vi.fn().mockResolvedValue({ data: null, error: null }) }) }),
}));

import { routeInboundWhatsAppMessage } from "../src/lib/services/whatsapp-inbound-router";

beforeEach(() => {
  handleWhatsAppBooking.mockReset().mockResolvedValue("BOOKING_REPLY");
});

describe("booking through the WhatsApp agent", () => {
  it("routes a natural-language registration request to the booking flow", async () => {
    const res = await routeInboundWhatsAppMessage({ phone: "919876543210", text: "I want to register for the women's networking event" });
    expect(res.command).toBe("BOOK");
    expect(res.replyText).toBe("BOOKING_REPLY");
    expect(handleWhatsAppBooking).toHaveBeenCalledWith("919876543210", "BOOK", {
      lang: "en",
      naturalText: "I want to register for the women's networking event",
    });
  });

  it("passes Tanglish through so the booking reply is in Tanglish", async () => {
    await routeInboundWhatsAppMessage({ phone: "919876543210", text: "bro women event ku register pannanum" });
    expect(handleWhatsAppBooking.mock.calls[0][2]).toMatchObject({ lang: "tanglish" });
  });

  it("still handles the explicit BOOK command", async () => {
    const res = await routeInboundWhatsAppMessage({ phone: "919876543210", text: "BOOK 2 CONFIRM Priya Sharma, priya@example.com" });
    expect(res.command).toBe("BOOK");
    expect(handleWhatsAppBooking.mock.calls[0][1]).toBe("BOOK 2 CONFIRM Priya Sharma, priya@example.com");
  });

  it("answers an information question about the event without starting a booking", async () => {
    const res = await routeInboundWhatsAppMessage({ phone: "919876543210", text: "What is the ticket price for the women's networking event?" });
    expect(handleWhatsAppBooking).not.toHaveBeenCalled();
    expect(res.replyText).toContain("₹799");
    expect(res.replyText).not.toMatch(/[஀-௿]/);
  });
});
