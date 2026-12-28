import "server-only";

import { cacheLife, cacheTag } from "next/cache";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { DirectoryPerson, SurveyPerson } from "@/lib/directory/types";
import { designationLabels } from "@/lib/content/member-taxonomy";
import { tidyName } from "@/lib/finance/attendees";
import { safeExternalUrl } from "@/lib/format";
import { createAdminClient } from "@/lib/supabase/admin";
import { read } from "@/lib/supabase/read";
import type { MemberDesignation } from "@/types/member";

export const PEOPLE_TAG = "directory-people";
const db = () => createAdminClient() as unknown as SupabaseClient;

interface Row {
  id: string; shown: boolean; member_id: string | null; name: string; has_photo: boolean; designation: string | null; category: string | null; city: string | null; business: string | null;
  industry: string | null; stage: string | null; about: string | null; website: string | null; choice: "yes" | "no" | null; choice_at: string | null; approved: boolean; hidden: boolean;
  asked_at: string | null; asked_times: number; own_listing: boolean; has_account: boolean; email: string; full_name: string; survey_business: string; survey_industry: string | null; survey_stage: string | null; survey_website: string | null;
  survey_about: string; survey_city: string | null; answered_at: string; token: string;
}

const rows = async () => (await read(db().rpc("csc_survey_people"))) as Row[];
const role = (row: Row) => (row.designation ? designationLabels[row.designation as MemberDesignation] ?? null : row.category);

/** Only what may be shown. Email address, phone number and token never leave this function. */
const toCard = (row: Row): DirectoryPerson => ({
  id: row.id, memberId: row.member_id, name: tidyName(row.name), photoUrl: row.has_photo && row.member_id ? `/api/members/${row.member_id}/portrait` : null, role: role(row),
  city: row.city, business: row.business, industry: row.industry, stage: row.stage, about: row.about, website: safeExternalUrl(row.website ?? undefined) ?? null,
});

/** The people of the member survey whose card is in the Founder Directory. */
export async function directoryPeople(): Promise<DirectoryPerson[]> {
  "use cache";
  cacheLife("minutes");
  // "directory" is renewed when a member changes what the CSC Profile shows.
  cacheTag(PEOPLE_TAG, "directory");
  return (await rows()).filter((row) => row.shown).map(toCard);
}

/** Everybody who answered the survey, for the admin list. */
export async function surveyPeople(): Promise<SurveyPerson[]> {
  return (await rows()).map((row) => ({
    id: row.id, name: row.full_name, business: row.survey_business, city: row.survey_city, email: row.email, answeredAt: row.answered_at, isMember: row.member_id !== null, hasAccount: row.has_account,
    ownListing: row.own_listing, shown: row.shown, approved: row.approved, hidden: row.hidden, choice: row.choice, choiceAt: row.choice_at, askedAt: row.asked_at, askedTimes: row.asked_times,
  }));
}

/** What a person decides about: the card as it will look, and the answer given so far. */
export interface Decision { id: string; token: string; choice: "yes" | "no" | null; card: DirectoryPerson; isMember: boolean; ownListing: boolean }
const toDecision = (row: Row): Decision => ({
  id: row.id, token: row.token, choice: row.choice, isMember: row.member_id !== null, ownListing: row.own_listing,
  card: { ...toCard(row), business: row.survey_business, industry: row.survey_industry, stage: row.survey_stage, website: safeExternalUrl(row.survey_website), city: row.city ?? row.survey_city, about: row.survey_about, role: role(row) },
});

const isToken = (value: string) => /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value);
export async function decisionByToken(token: string): Promise<Decision | null> {
  if (!isToken(token)) return null;
  const row = (await rows()).find((one) => one.token === token.toLowerCase());
  return row ? toDecision(row) : null;
}
/** For a signed-in person: only the email address that was confirmed at sign-in counts, never the phone number. */
export async function decisionByEmail(email: string): Promise<Decision | null> {
  const row = (await rows()).find((one) => one.email.toLowerCase() === email.trim().toLowerCase());
  return row ? toDecision(row) : null;
}

export async function saveDecision(id: string, choice: "yes" | "no", about: string | null): Promise<void> {
  await read(db().from("csc_members").update({ directory_choice: choice, directory_choice_at: new Date().toISOString(), ...(about ? { directory_text: about } : {}) }).eq("id", id).select("id"));
}

export async function setPersonState(id: string, change: "approve" | "hide" | "show"): Promise<string | null> {
  const values = change === "approve" ? { directory_approved_at: new Date().toISOString(), directory_hidden: false } : { directory_hidden: change === "hide" };
  const saved = (await read(db().from("csc_members").update(values).eq("id", id).select("full_name"))) as { full_name: string }[];
  return saved[0]?.full_name ?? null;
}
