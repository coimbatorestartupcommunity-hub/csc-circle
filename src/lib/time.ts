/**
 * Clock and ID helpers.
 *
 * Reading the clock or generating a random ID is impure, and React's purity lint rule rejects it
 * inside a component body. Keeping the reads here makes the intent explicit (these values are
 * "as of now", per request or per click) and gives tests one place to stub.
 */
export function nowMs(): number {
  return Date.now();
}

/** A unique, URL-safe key such as "web-contact-1767520000000-k3j9x2a", for idempotency headers. */
export function uniqueKey(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).substring(2, 9)}`;
}
