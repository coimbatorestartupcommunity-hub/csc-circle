import { createHmac, timingSafeEqual } from "node:crypto";

/** Old copies of a message are refused, so a captured one cannot be replayed later. */
const MAX_AGE_SECONDS = 5 * 60;
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/** Resend signs "id.timestamp.body" with the secret from its Webhooks page (whsec_...). */
export function isValidResendSignature(
  headers: { id: string | null; timestamp: string | null; signature: string | null },
  body: string,
  secret: string,
  now = Date.now(),
): boolean {
  const { id, timestamp, signature } = headers;
  if (!id || !timestamp || !signature || !secret) return false;
  const age = Math.abs(now / 1000 - Number(timestamp));
  if (!Number.isFinite(age) || age > MAX_AGE_SECONDS) return false;
  const expected = createHmac("sha256", Buffer.from(secret.replace(/^whsec_/, ""), "base64")).update(`${id}.${timestamp}.${body}`).digest();
  return signature.split(" ").some((part) => {
    const [version, value] = part.split(",");
    const given = Buffer.from(value ?? "", "base64");
    return version === "v1" && given.length === expected.length && timingSafeEqual(given, expected);
  });
}

export type EmailOutcome = { notificationId: string; outcome: "delivered" | "bounced" | "complained" };

/** Null for events we do not record, and for emails that are not in the notifications list (such as sign-in codes). */
export function parseResendEvent(body: string): EmailOutcome | null {
  let event: { type?: unknown; data?: { tags?: Record<string, unknown> | { name?: unknown; value?: unknown }[] } } | null;
  try {
    event = JSON.parse(body);
  } catch {
    return null;
  }
  const outcome = { "email.delivered": "delivered", "email.bounced": "bounced", "email.complained": "complained" }[String(event?.type)] as EmailOutcome["outcome"] | undefined;
  const tags = event?.data?.tags;
  const id = Array.isArray(tags) ? tags.find((t) => t?.name === "notification_id")?.value : tags?.notification_id;
  return outcome && typeof id === "string" && UUID.test(id) ? { notificationId: id, outcome } : null;
}
