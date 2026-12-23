import { afterEach, describe, expect, it, vi } from "vitest";

describe("approved WhatsApp templates", () => {
  afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.resetModules(); });

  it("uses Meta's list, and the saved names when Meta cannot be asked", async () => {
    vi.stubEnv("WHATSAPP_BUSINESS_ACCOUNT_ID", "1");
    vi.stubEnv("WHATSAPP_ACCESS_TOKEN", "token");
    vi.stubEnv("WHATSAPP_APPROVED_TEMPLATES", "csc_backup");
    const fetchMock = vi.fn().mockResolvedValueOnce(new Response("{}", { status: 401 })).mockResolvedValue(Response.json({ data: [{ name: "csc_login_otp" }] }));
    vi.stubGlobal("fetch", fetchMock);
    const { isTemplateApproved } = await import("@/lib/services/whatsapp-gateway");
    expect(await isTemplateApproved("csc_backup")).toBe(true);
    expect(await isTemplateApproved("csc_login_otp")).toBe(true);
    expect(await isTemplateApproved("csc_event_reminder")).toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
