import "server-only";

/**
 * MSG91 OTP Widget (hosted OTP), called from the server.
 *
 * Why: Meta only lets a business start a WhatsApp chat with an approved template, and our WhatsApp account is not
 * eligible to create the Authentication template. MSG91's hosted OTP sends the code on WhatsApp with MSG91's own
 * default template, so it reaches people who have never messaged us. MSG91 also generates and checks the code.
 *
 * Needs MSG91_OTP_WIDGET_ID and MSG91_OTP_WIDGET_TOKEN. When either is missing everything here reports "not enabled"
 * and the callers fall back to our own code flow, so nothing breaks without them.
 */

const BASE_URL = "https://control.msg91.com/api/v5/widget";
const TIMEOUT_MS = 8000;

function credentials(): { widgetId: string; tokenAuth: string } | null {
  const widgetId = process.env.MSG91_OTP_WIDGET_ID?.trim();
  const tokenAuth = process.env.MSG91_OTP_WIDGET_TOKEN?.trim();
  return widgetId && tokenAuth ? { widgetId, tokenAuth } : null;
}

export function isMsg91WidgetOtpEnabled(): boolean {
  return credentials() !== null;
}

async function post(path: string, payload: Record<string, unknown>): Promise<{ type?: string; message?: string } | null> {
  const creds = credentials();
  if (!creds) return null;
  try {
    const res = await fetch(`${BASE_URL}/${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", tokenAuth: creds.tokenAuth },
      body: JSON.stringify({ widgetId: creds.widgetId, tokenAuth: creds.tokenAuth, ...payload }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
      cache: "no-store",
    });
    return (await res.json().catch(() => null)) as { type?: string; message?: string } | null;
  } catch (err) {
    console.warn("[msg91-otp-widget] request failed:", err instanceof Error ? err.name : "error");
    return null;
  }
}

/** Sends a code to a number written as digits with country code (for example 919876543210). Returns MSG91's request id. */
export async function sendWidgetOtp(identifier: string): Promise<{ ok: true; reqId: string } | { ok: false; error: string }> {
  const digits = identifier.replace(/\D/g, "");
  if (digits.length < 10) return { ok: false, error: "invalid_number" };
  const body = await post("sendOtp", { identifier: digits });
  if (body?.type === "success" && typeof body.message === "string" && body.message) {
    return { ok: true, reqId: body.message };
  }
  return { ok: false, error: body?.message || "send_failed" };
}

/** True only when MSG91 confirms the code for that request id. */
export async function verifyWidgetOtp(reqId: string, otp: string): Promise<boolean> {
  if (!reqId || !/^\d{4,8}$/.test(otp)) return false;
  const body = await post("verifyOtp", { reqId, otp });
  return body?.type === "success";
}
