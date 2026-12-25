// @vitest-environment node
import { describe, expect, it, vi, beforeEach } from "vitest";
import { POST } from "@/app/api/contact/route";

const save = vi.hoisted(() => vi.fn(async (input: Record<string, unknown>) => (input ? "c-12345" : "")));
vi.mock("@/lib/services/contact-messages", () => ({ saveContactMessage: save }));
const earlier = vi.hoisted(() => vi.fn(async (): Promise<string | null> => null));
vi.mock("@/lib/services/already-sent", () => ({ sameContactMessage: earlier }));
vi.mock("@/lib/services/team-alerts", () => ({ dispatchTeamWhatsAppAlert: vi.fn(async () => ({ success: true })) }));

describe("POST /api/contact route handler", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns 400 when body is malformed JSON", async () => {
    const req = new Request("http://localhost:3000/api/contact", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "not-json{",
    });
    const res = await POST(req);
    expect(res.status).toBe(400);
    const data = await res.json();
    expect(data.success).toBe(false);
    expect(data.error).toContain("Invalid JSON");
  });

  it("returns 400 when name is missing or too short", async () => {
    const req = new Request("http://localhost:3000/api/contact", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: "A",
        phone: "9876543210",
        whatsappConsent: true,
      }),
    });
    const res = await POST(req);
    expect(res.status).toBe(400);
    const data = await res.json();
    expect(data.success).toBe(false);
    expect(data.error).toContain("Name must be at least 2 characters");
  });

  it("returns 400 when phone number is invalid", async () => {
    const req = new Request("http://localhost:3000/api/contact", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: "Vikash",
        phone: "12345",
        whatsappConsent: true,
      }),
    });
    const res = await POST(req);
    expect(res.status).toBe(400);
    const data = await res.json();
    expect(data.success).toBe(false);
    expect(data.error).toContain("Invalid phone number");
  });

  it("returns 400 when whatsappConsent is missing", async () => {
    const req = new Request("http://localhost:3000/api/contact", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: "Vikash",
        phone: "9876543210",
      }),
    });
    const res = await POST(req);
    expect(res.status).toBe(400);
    const data = await res.json();
    expect(data.success).toBe(false);
  });

  it("silently traps bots when honeypot field is populated", async () => {
    const req = new Request("http://localhost:3000/api/contact", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: "Spam Bot",
        phone: "9876543210",
        whatsappConsent: true,
        _hp: "bot-url.com",
      }),
    });
    const res = await POST(req);
    expect(res.status).toBe(202);
    const data = await res.json();
    expect(data.success).toBe(true);
    expect(data.contactId).toBe("bot-discarded");
    expect(save).not.toHaveBeenCalled();
  });

  it("saves the message with the number in one format", async () => {
    const res = await POST(new Request("http://localhost:3000/api/contact", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-forwarded-for": "192.168.1.101" },
      body: JSON.stringify({ name: "Asha Rao", phone: "9876543210", inquiry: "Looking for startup collaboration", whatsappConsent: true }),
    }));
    expect(res.status).toBe(202);
    expect(await res.json()).toMatchObject({ success: true, contactId: "c-12345" });
    expect(save).toHaveBeenCalledWith({ name: "Asha Rao", phone: "+919876543210", chatId: "919876543210@c.us", message: "Looking for startup collaboration", whatsappConsent: true });
  });

  it("never claims success when the message was not saved", async () => {
    save.mockRejectedValueOnce(new Error("database is down"));
    const res = await POST(new Request("http://localhost:3000/api/contact", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-forwarded-for": "192.168.1.102" },
      body: JSON.stringify({ name: "Asha Rao", phone: "9876543299", whatsappConsent: false }),
    }));
    expect(res.status).toBe(503);
    expect(await res.json()).toMatchObject({ success: false, error: expect.stringContaining("could not be saved") });
  });
});
