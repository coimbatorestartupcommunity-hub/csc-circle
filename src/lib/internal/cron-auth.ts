import { timingSafeEqual } from "node:crypto";

export interface CronSecret {
  /** The configured secret (usually from an env var). Undefined or too short means "not configured". */
  value: string | undefined;
  /** Secrets shorter than this are treated as unconfigured, so a weak value can never grant access. */
  minLength: number;
}

function safeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

/**
 * Authenticates a scheduled-job request. It passes only when the caller proves knowledge of one of
 * the configured secrets, either as `Authorization: Bearer <secret>` (what Vercel Cron sends when
 * CRON_SECRET is set) or in one of the optional custom headers (for external pingers).
 *
 * Deliberately does NOT trust headers such as `x-vercel-cron`: any client can set those.
 */
export function hasCronSecret(request: Request, secrets: CronSecret[], customHeaders: string[] = []): boolean {
  const authorization = request.headers.get("authorization") ?? "";
  for (const { value, minLength } of secrets) {
    if (!value || value.length < minLength) continue;
    if (safeEqual(authorization, `Bearer ${value}`)) return true;
    for (const header of customHeaders) {
      if (safeEqual(request.headers.get(header) ?? "", value)) return true;
    }
  }
  return false;
}
