import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { isValidResendSignature, parseResendEvent } from "@/lib/notifications/resend-webhook";

const key = Buffer.from("test-signing-key");
const secret = `whsec_${key.toString("base64")}`;
const now = 1_798_000_000_000;
const timestamp = String(now / 1000);
const notification = "7b0c8a52-3f0e-4c55-9d1a-0a4b8a3c1f22";
const body = JSON.stringify({ type: "email.bounced", data: { tags: { notification_id: notification } } });
const sign = (text: string) => `v1,${createHmac("sha256", key).update(`msg_1.${timestamp}.${text}`).digest("base64")}`;

describe("Resend delivery reports", () => {
  it("accepts a correctly signed report and refuses changed, unsigned or old ones", () => {
    const headers = { id: "msg_1", timestamp, signature: sign(body) };
    expect(isValidResendSignature(headers, body, secret, now)).toBe(true);
    expect(isValidResendSignature(headers, `${body} `, secret, now)).toBe(false);
    expect(isValidResendSignature({ ...headers, signature: null }, body, secret, now)).toBe(false);
    expect(isValidResendSignature(headers, body, secret, now + 10 * 60_000)).toBe(false);
  });

  it("reads bounces and ignores unknown events and emails without a notification", () => {
    expect(parseResendEvent(body)).toEqual({ notificationId: notification, outcome: "bounced" });
    expect(parseResendEvent(body.replace("email.bounced", "email.opened"))).toBeNull();
    expect(parseResendEvent(body.replace(notification, "security-code-1"))).toBeNull();
    expect(parseResendEvent("not json")).toBeNull();
  });
});
