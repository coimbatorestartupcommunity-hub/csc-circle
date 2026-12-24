// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("next/server", async (original) => ({ ...(await original<typeof import("next/server")>()), after: vi.fn() }));

import { buildEmailSample, EMAIL_SAMPLES, previewHtml } from "@/lib/notifications/email-samples";
import { definitions } from "@/lib/notifications/templates";

/** Templates that no part of the site sends. */
const NEVER_SENT = ["EventRegistrationNotConfirmed", "PaidEventRegistrationConfirmed", "PaidEventRegistrationReceived", "OperationalAlert"];

beforeEach(() => {
  vi.stubEnv("SMTP_HOST", "smtp.gmail.com");
  vi.stubEnv("SMTP_PORT", "465");
  vi.stubEnv("SMTP_USER", "team@example.com");
  vi.stubEnv("SMTP_APP_PASSWORD", "test-only-value");
  vi.stubEnv("CSC_SUPPORT_EMAIL", "team@example.com");
  vi.stubEnv("CSC_ADMIN_NOTIFICATION_EMAILS", "team@example.com");
  vi.stubEnv("APP_BASE_URL", "https://csc.example.com");
});
afterEach(() => vi.unstubAllEnvs());

describe("every email the site sends", () => {
  it.each(EMAIL_SAMPLES.map((sample) => [sample.id, sample] as const))("%s is complete and readable", async (id) => {
    const built = await buildEmailSample(id);
    const { subject, html, text } = built!.message;
    expect(subject.length).toBeGreaterThan(5);
    expect(subject.length).toBeLessThanOrEqual(170);
    for (const part of [subject, html, text]) expect(part).not.toMatch(/undefined|\[object Object\]|\bNaN\b|Invalid Date|>null</);
    // Formatting written into a text field shows up as raw code in the email.
    expect(html).not.toMatch(/&lt;\/?(p|strong|b|br|a|div|span|ul|li)\b/);
    expect(text).not.toMatch(/<\/?(p|strong|b|br|a|div|span|ul|li)\b/);
    expect(html).not.toContain("�");
    expect(previewHtml(built!.message)).not.toContain("cid:");
  });

  it("lists each one once, and none is missing", () => {
    const ids = EMAIL_SAMPLES.map((sample) => sample.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(Object.keys(definitions).filter((key) => !ids.includes(key) && !NEVER_SENT.includes(key))).toEqual([]);
  });

  it("finds nothing for an unknown name", async () => {
    expect(await buildEmailSample("Unknown")).toBeNull();
  });
});
