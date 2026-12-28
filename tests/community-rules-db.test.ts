// @vitest-environment node
import { beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { createTestDatabase } from "./helpers/database";

/** The rules for reviews, the Founder Directory and the public numbers, checked in a real database with every migration. */
let db: PGlite;
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const GUEST = id(1), NO_SHOW = id(2), STRANGER = id(3);
const EVENT = id(11), EVENT_WITHOUT_CHECK_IN = id(12), CANCELLED = id(13);
const STORY = id(21), STORY_WITHOUT_EVENT = id(22);

const rows = async <Row,>(sql: string, values: unknown[] = []) => (await db.query<Row>(sql, values)).rows;
async function as<Result>(user: string | null, role: "authenticated" | "anon", work: () => Promise<Result>): Promise<Result> {
  await db.exec(`select set_config('request.jwt.claim.sub', '${user ?? ""}', false); set role ${role}`);
  try { return await work(); } finally { await db.exec("reset role; select set_config('request.jwt.claim.sub', '', false)"); }
}
const mine = (user: string) => as(user, "authenticated", () => rows<{ kind: string; id: string; reviewed: boolean }>("select kind, id, reviewed from public.csc_my_activities()"));
const review = (user: string, kind: string, target: string) =>
  as(user, "authenticated", () => db.query(`insert into public.reviews(user_id, rating, review, kind, ${kind === "event" ? "event_id" : "collaboration_id"}, moderation, publication_consent) values ($1, 5, 'A real evening with real people.', $2, $3, 'submitted', true)`, [user, kind, target]));

beforeAll(async () => {
  db = await createTestDatabase();
  for (const [n, user] of [GUEST, NO_SHOW, STRANGER].entries()) await db.query("insert into auth.users(id, email, email_confirmed_at) values ($1, $2, now())", [user, `person${n + 1}@example.com`]);
  const event = (key: string, slug: string, extra = "null") => db.exec(`insert into public.events(id, slug, title, category, description, starts_at, ends_at, location, status, registration_state, cancelled_at) values ('${key}', '${slug}', '${slug}', 'meetup', 'About', now() - interval '2 days', now() - interval '1 day', 'Coimbatore', 'published', 'completed', ${extra})`);
  await event(EVENT, "with-check-in"); await event(EVENT_WITHOUT_CHECK_IN, "without-check-in"); await event(CANCELLED, "cancelled", "now()");
  const seat = (user: string, key: string, status: string, attendance: string) => db.query("insert into public.event_registrations(user_id, event_id, reference, status, attendance, attendee_name) values ($1, $2, $3, $4, $5, 'Guest')", [user, key, crypto.randomUUID(), status, attendance]);
  await seat(GUEST, EVENT, "checked_in", "checked_in"); await seat(NO_SHOW, EVENT, "confirmed", "not_attended");
  await seat(NO_SHOW, EVENT_WITHOUT_CHECK_IN, "confirmed", "not_attended"); await seat(STRANGER, EVENT_WITHOUT_CHECK_IN, "cancelled", "not_attended");
  await seat(GUEST, CANCELLED, "confirmed", "not_attended");
  for (const [key, slug, event] of [[STORY, "story", `'${EVENT}'`], [STORY_WITHOUT_EVENT, "old-story", "null"]]) await db.exec(`insert into public.collaborations(id, slug, title, summary, category, status, publication_status, event_id) values ('${key}', '${slug}', '${slug}', 'About', 'Community', 'completed', 'published', ${event})`);
}, 120_000);

describe("who may review", () => {
  it("offers a guest the event and its collaboration, and nobody else", async () => {
    expect((await mine(GUEST)).map((one) => one.id).sort()).toEqual([EVENT, STORY].sort());
    expect((await mine(STRANGER))).toEqual([]);
  });
  it("counts a confirmed place when nobody was checked in, but never a cancelled one", async () => {
    expect((await mine(NO_SHOW)).map((one) => one.id)).toEqual([EVENT_WITHOUT_CHECK_IN]);
  });
  it("refuses a review by somebody who was not there, even without the website", async () => {
    await expect(review(NO_SHOW, "event", EVENT)).rejects.toThrow(/took part/);
    await expect(review(NO_SHOW, "collaboration", STORY)).rejects.toThrow(/guests/);
    await expect(review(GUEST, "collaboration", STORY_WITHOUT_EVENT)).rejects.toThrow(/guests/);
    await expect(review(GUEST, "event", CANCELLED)).rejects.toThrow(/took part/);
  });
  it("saves the review of a guest and does not ask again", async () => {
    await review(GUEST, "event", EVENT);
    expect((await mine(GUEST)).find((one) => one.id === EVENT)?.reviewed).toBe(true);
    await db.exec("update public.reviews set moderation = 'approved'");
  });
});

describe("the Founder Directory", () => {
  const people = () => rows<Record<string, unknown>>("select * from public.csc_survey_people()");
  const answer = (email: string, name: string) => db.query("insert into public.csc_members(full_name, contact_number, email, city, member_category, business_or_idea_name, industry_sector, current_stage, description, support_needed, submission_token) values ($1, '9876500001', $2, 'Coimbatore', 'Startup Founder', 'Secret Startup', 'Manufacturing', 'Launched', 'What the team should know.', array['Skill Development'], gen_random_uuid())", [name, email]);
  it("shows nothing of the survey before the team has approved and the person has agreed", async () => {
    await answer("new@example.com", "New Person");
    expect((await people())[0]).toMatchObject({ shown: false, approved: false, business: null, about: null, industry: null, stage: null, website: null });
    await db.exec("update public.csc_members set directory_choice = 'yes'");
    expect((await people())[0]).toMatchObject({ shown: false });
    await db.exec("update public.csc_members set directory_approved_at = now()");
    expect((await people())[0]).toMatchObject({ shown: true, business: "Secret Startup", about: "What the team should know.", stage: "Launched" });
  });
  it("takes the card away as soon as the person says no or the team hides it", async () => {
    await db.exec("update public.csc_members set directory_hidden = true");
    expect((await people())[0]).toMatchObject({ shown: false });
    await db.exec("update public.csc_members set directory_hidden = false, directory_choice = 'no'");
    expect((await people())[0]).toMatchObject({ shown: false, business: null });
  });
  it("keeps the newest answers of a person", async () => {
    await db.exec("update public.csc_members set created_at = now() - interval '1 day'");
    await answer("new@example.com", "New Person Again");
    expect((await people()).map((person) => person.full_name)).toEqual(["New Person Again"]);
  });
  it("gives the list to the server only", async () => {
    for (const role of ["anon", "authenticated"] as const) await expect(as(GUEST, role, people)).rejects.toThrow(/permission denied/);
  });
});

describe("public facts", () => {
  it("counts events that took place and guests who were checked in", async () => {
    // The migrations bring three example events with them.
    const [numbers] = await as(null, "anon", () => rows<{ events: number; guests: number }>("select * from public.csc_community_numbers()"));
    expect(numbers).toMatchObject({ events: 5, guests: 1 });
    const past = await as(null, "anon", () => rows<{ slug: string; guests: number; story: string | null }>("select slug, guests, story from public.csc_past_events(5)"));
    expect(past.find((event) => event.slug === "with-check-in")).toMatchObject({ guests: 1, story: "story" });
    expect(past.map((event) => event.slug)).not.toContain("cancelled");
  });
  it("shows only confirmed dates without a page, and nothing internal", async () => {
    await db.exec("insert into public.event_plans(title, starts_at, ends_at, state, partner, notes) values ('Founders Meet Salem', now() + interval '9 days', now() + interval '10 days', 'confirmed', 'Secret partner', 'Secret note'), ('Only an idea', now() + interval '9 days', now() + interval '10 days', 'idea', '', ''), ('Long ago', now() - interval '9 days', now() - interval '8 days', 'confirmed', '', '')");
    const dates = await as(null, "anon", () => rows<{ title: string }>("select * from public.csc_confirmed_dates()"));
    expect(dates.map((date) => date.title)).toEqual(["Founders Meet Salem"]);
    expect(JSON.stringify(dates)).not.toContain("Secret");
  });
});
