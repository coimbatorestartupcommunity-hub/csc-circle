import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { isMsg91WidgetOtpEnabled, sendWidgetOtp, verifyWidgetOtp } from "../src/lib/services/msg91-otp-widget";

const fetchMock = vi.fn();

function reply(body: unknown) {
  fetchMock.mockResolvedValueOnce({ json: async () => body });
}

describe("MSG91 OTP widget client", () => {
  beforeEach(() => {
    vi.stubGlobal("fetch", fetchMock);
    process.env.MSG91_OTP_WIDGET_ID = "widget123";
    process.env.MSG91_OTP_WIDGET_TOKEN = "token123";
  });
  afterEach(() => {
    fetchMock.mockReset();
    vi.unstubAllGlobals();
    delete process.env.MSG91_OTP_WIDGET_ID;
    delete process.env.MSG91_OTP_WIDGET_TOKEN;
  });

  it("is off until both settings exist, so callers keep their own flow", async () => {
    delete process.env.MSG91_OTP_WIDGET_TOKEN;
    expect(isMsg91WidgetOtpEnabled()).toBe(false);
    expect(await sendWidgetOtp("919342877474")).toEqual({ ok: false, error: "send_failed" });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("sends the number with country code and returns MSG91's request id", async () => {
    reply({ type: "success", message: "req-abc" });
    const res = await sendWidgetOtp("+91 93428 77474");
    expect(res).toEqual({ ok: true, reqId: "req-abc" });
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("https://control.msg91.com/api/v5/widget/sendOtp");
    expect(init.headers.tokenAuth).toBe("token123");
    expect(JSON.parse(init.body)).toMatchObject({ widgetId: "widget123", tokenAuth: "token123", identifier: "919342877474" });
  });

  it("reports MSG91 refusals instead of pretending the code was sent", async () => {
    reply({ type: "error", message: "Invalid Captcha Token." });
    expect(await sendWidgetOtp("919342877474")).toEqual({ ok: false, error: "Invalid Captcha Token." });
  });

  it("reports a network failure as not sent", async () => {
    fetchMock.mockRejectedValueOnce(new Error("offline"));
    expect((await sendWidgetOtp("919342877474")).ok).toBe(false);
  });

  it("rejects numbers that are too short without calling MSG91", async () => {
    expect(await sendWidgetOtp("12345")).toEqual({ ok: false, error: "invalid_number" });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("verifies only when MSG91 confirms the code", async () => {
    reply({ type: "success", message: "OTP verified successfully" });
    expect(await verifyWidgetOtp("req-abc", "482915")).toBe(true);
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toMatchObject({ reqId: "req-abc", otp: "482915" });

    reply({ type: "error", message: "otp not match" });
    expect(await verifyWidgetOtp("req-abc", "000000")).toBe(false);
  });

  it("never calls MSG91 for a malformed code", async () => {
    expect(await verifyWidgetOtp("req-abc", "12ab56")).toBe(false);
    expect(await verifyWidgetOtp("", "482915")).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
