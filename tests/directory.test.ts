import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { directoryQuestionMessage } from "@/lib/directory/ask-email";
import { arrivalTime, canAsk, type DirectoryPerson, type SurveyPerson } from "@/lib/directory/types";
import { directoryChoices, emptyDirectoryFilters, filterDirectory, type DirectoryEntry } from "@/lib/services/directory";
import type { Startup } from "@/types";

const startup = (values: Partial<Startup>): DirectoryEntry => ({ kind: "startup", startup: { id: values.name!, slug: "a", name: "", industry: "ai", description: "", collaboration: [], founder: { id: "f", name: "Asha", role: "Founder" }, status: "published", ...values } });
const person = (values: Partial<DirectoryPerson>): DirectoryEntry => ({ kind: "person", person: { id: values.name!, memberId: null, name: "", photoUrl: null, role: null, city: null, business: null, industry: null, stage: null, about: null, website: null, ...values } });
const entries = [
  startup({ name: "Alpha AI", description: "Tools for builders.", city: "Coimbatore", stage: "Launched" }),
  person({ name: "Bala", business: "Beta Foods", industry: "Food & Hospitality", stage: "Launched", city: "Tiruppur" }),
  person({ name: "Gita", role: "Startup Founder" }),
];
const found = (filters: object) => filterDirectory(entries, { ...emptyDirectoryFilters, ...filters }).map((entry) => (entry.kind === "startup" ? entry.startup.name : entry.person.name));

describe("the Founder Directory", () => {
  it("shows startups and people together, and finds them by every word", () => {
    expect(found({})).toEqual(["Alpha AI", "Bala", "Gita"]);
    expect(found({ search: "beta tiruppur" })).toEqual(["Bala"]);
    expect(found({ search: "asha" })).toEqual(["Alpha AI"]);
    expect(found({ search: "nobody" })).toEqual([]);
  });
  it("filters by industry, stage and city", () => {
    expect(found({ industry: "Artificial Intelligence" })).toEqual(["Alpha AI"]);
    expect(found({ stage: "Launched" })).toEqual(["Alpha AI", "Bala"]);
    expect(found({ stage: "Launched", city: "Tiruppur" })).toEqual(["Bala"]);
  });
  it("offers only choices that lead to somebody", () => {
    expect(directoryChoices(entries)).toEqual({ industry: ["Artificial Intelligence", "Food & Hospitality"], stage: ["Launched"], city: ["Coimbatore", "Tiruppur"] });
  });
});

const survey = (values: Partial<SurveyPerson>): SurveyPerson => ({ id: "1", name: "Bala", business: "Beta Foods", city: null, email: "bala@example.com", answeredAt: "2026-12-01T00:00:00Z", isMember: false, hasAccount: false, ownListing: false, shown: false, approved: true, hidden: false, choice: null, choiceAt: null, askedAt: null, askedTimes: 0, ...values });

describe("asking for permission", () => {
  beforeEach(() => {
    vi.stubEnv("SMTP_HOST", "smtp.gmail.com");
    vi.stubEnv("SMTP_USER", "sender@example.com");
    vi.stubEnv("SMTP_APP_PASSWORD", "not-a-real-password");
    vi.stubEnv("CSC_SUPPORT_EMAIL", "support@example.com");
    vi.stubEnv("CSC_ADMIN_NOTIFICATION_EMAILS", "team@example.com");
  });
  afterEach(() => vi.unstubAllEnvs());
  const now = Date.parse("2026-12-29T06:00:00Z");
  it("asks only people who are approved and have not decided, and never twice within three days", () => {
    expect(canAsk(survey({}), now)).toBe(true);
    for (const values of [{ choice: "yes" as const }, { choice: "no" as const }, { approved: false }, { hidden: true }, { ownListing: true }, { askedAt: "2026-12-28T06:00:00Z" }]) expect(canAsk(survey(values), now)).toBe(false);
    expect(canAsk(survey({ askedAt: "2026-12-25T06:00:00Z" }), now)).toBe(true);
  });
  it("does not wake anybody at night", () => {
    expect(arrivalTime(new Date("2026-12-28T23:00:00Z"))?.toISOString()).toBe("2026-12-29T04:30:00.000Z"); // 4:30 am, waits until 10 am
    expect(arrivalTime(new Date("2026-12-29T15:00:00Z"))?.toISOString()).toBe("2026-12-30T04:30:00.000Z"); // 8:30 pm, waits until the next morning
    expect(arrivalTime(new Date("2026-12-29T06:00:00Z"))).toBeNull(); // 11:30 am, at once
  });
  it("says what is shown, what never is, and how to join", () => {
    const base = { name: "Bala <b>", token: "00000000-0000-4000-8000-000000000001", business: "Beta & Foods", industry: "Food", city: null };
    const guest = directoryQuestionMessage({ ...base, isMember: false });
    expect(guest.text).toContain("/directory-choice?card=00000000-0000-4000-8000-000000000001");
    expect(guest.text).toContain("Your phone number and email address are never shown.");
    expect(guest.text).toContain("/membership");
    expect(guest.html).toContain("Beta &amp; Foods");
    expect(guest.html).not.toContain("Bala <b>");
    expect(directoryQuestionMessage({ ...base, isMember: true }).text).not.toContain("Membership of CSC is free");
  });
});
