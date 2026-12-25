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

/**
 * Date and time inputs always mean Indian time, on every computer. The browser's own `new Date(value)` reads the time zone of
 * the computer, and `toISOString()` writes UTC: a saved 6:00 pm came back as 12:30 pm and moved again with every save.
 */
export function toIstInput(instant: string | number | null | undefined): string {
  if (instant === null || instant === undefined || instant === "") return "";
  const ms = new Date(instant).getTime();
  return Number.isNaN(ms) ? "" : new Date(ms + 330 * 60_000).toISOString().slice(0, 16);
}

/** The moment that an input such as "2026-12-29T18:00" means, in milliseconds. NaN for an empty or broken value. */
export function fromIstInput(value: string): number {
  return Date.parse(`${value.slice(0, 16)}:00+05:30`);
}
