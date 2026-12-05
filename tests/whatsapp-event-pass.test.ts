import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("../src/lib/supabase/admin", () => ({ createAdminClient: vi.fn() }));

import { formatEventPassReply } from "../src/lib/services/whatsapp-event-pass";

const pass = {
  reference: "CSC-EVT-7B9A2F",
  attendeeName: "Priya",
  eventTitle: "Women Entrepreneurs Networking Meet",
  startsAt: "2026-12-19T10:30:00.000Z",
  venue: "Living Room, Coimbatore",
  token: "a".repeat(64),
  qrImageUrl: `https://csc.logicintelligencetechnologies.in/api/pass-qr/${"a".repeat(64)}.png`,
};

describe("formatEventPassReply", () => {
  it("includes the event, reference and the QR link, in English", () => {
    const text = formatEventPassReply(pass, false);
    expect(text).toContain("Your Event Pass is Ready");
    expect(text).toContain("Women Entrepreneurs Networking Meet");
    expect(text).toContain("CSC-EVT-7B9A2F");
    expect(text).toContain(pass.qrImageUrl);
  });

  it("switches to Tanglish and never uses Tamil script", () => {
    const text = formatEventPassReply(pass, true);
    expect(text).toContain("Ungal Event Pass Ready");
    expect(/[஀-௿]/.test(text)).toBe(false);
  });
});
