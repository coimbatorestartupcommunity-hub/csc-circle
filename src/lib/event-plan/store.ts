import "server-only";

import { cacheLife, cacheTag } from "next/cache";
import type { EventPlan, PlanStep, PlanValues } from "@/lib/event-plan/rules";
import type { LooseClient } from "@/lib/finance/finance-settings";
import { createAdminClient } from "@/lib/supabase/admin";
import { read } from "@/lib/supabase/read";

/** The plan of the year in the database. */
export const PLAN_CACHE = "event-plan";
const TABLE = "event_plans";
const COLUMNS = "id,online,title,starts_at,ends_at,place,partner,seats,price_paise,sponsor_goal_paise,lead,state,called,date_ok,hall_ok,sponsor_ok,notes,event_id,event:events(slug,status)";
const db = () => createAdminClient() as unknown as LooseClient;

interface Row {
  id: string; online: boolean; title: string; starts_at: string; ends_at: string; place: string; partner: string; seats: number | null;
  price_paise: number | null; sponsor_goal_paise: number | null; lead: string | null; state: EventPlan["state"]; called: boolean; date_ok: boolean;
  hall_ok: boolean; sponsor_ok: boolean; notes: string; event_id: string | null; event?: { slug: string; status: string } | null;
}
const fromRow = (row: Row): EventPlan => ({
  id: row.id, online: row.online, title: row.title, startsAt: row.starts_at, endsAt: row.ends_at, place: row.place, partner: row.partner, seats: row.seats,
  pricePaise: row.price_paise, sponsorGoalPaise: row.sponsor_goal_paise, lead: row.lead, state: row.state, called: row.called, dateOk: row.date_ok,
  hallOk: row.hall_ok, sponsorOk: row.sponsor_ok, notes: row.notes, eventId: row.event_id, eventSlug: row.event?.status === "published" ? row.event.slug : null,
});
const toRow = (values: PlanValues) => ({
  online: values.online, title: values.title, starts_at: values.startsAt, ends_at: values.endsAt, place: values.place, partner: values.partner, seats: values.seats,
  price_paise: values.pricePaise, sponsor_goal_paise: values.sponsorGoalPaise, lead: values.lead, state: values.state, notes: values.notes, event_id: values.eventId,
});
const STEP_COLUMNS: Record<PlanStep, string> = { called: "called", dateOk: "date_ok", hallOk: "hall_ok", sponsorOk: "sponsor_ok" };

export async function listPlans(): Promise<EventPlan[]> {
  return ((await read(db().from(TABLE).select(COLUMNS).order("starts_at", { ascending: true }).limit(500))) as Row[]).map(fromRow);
}

export async function findPlan(id: string): Promise<EventPlan | null> {
  const row = (await read(db().from(TABLE).select(COLUMNS).eq("id", id).maybeSingle())) as Row | null;
  return row ? fromRow(row) : null;
}

export async function addPlan(values: PlanValues, userId: string): Promise<string> {
  return ((await read(db().from(TABLE).insert({ ...toRow(values), created_by: userId }).select("id").single())) as { id: string }).id;
}

/** False when the event was deleted in the meantime. */
export async function changePlan(id: string, values: PlanValues): Promise<boolean> {
  return Boolean(await read(db().from(TABLE).update({ ...toRow(values), updated_at: new Date().toISOString() }).eq("id", id).select("id").maybeSingle()));
}

export async function tickPlan(id: string, step: PlanStep, done: boolean): Promise<boolean> {
  return Boolean(await read(db().from(TABLE).update({ [STEP_COLUMNS[step]]: done, updated_at: new Date().toISOString() }).eq("id", id).select("id").maybeSingle()));
}

export async function deletePlan(id: string): Promise<boolean> {
  return Boolean(await read(db().from(TABLE).delete().eq("id", id).select("id").maybeSingle()));
}

export interface ConfirmedDate { id: string; title: string; startsAt: string; endsAt: string; place: string; online: boolean }

/** What visitors may know: confirmed dates that have no page of their own yet. Partners, prices and notes stay inside the team. */
export async function confirmedDates(): Promise<ConfirmedDate[]> {
  "use cache";
  cacheLife("minutes");
  cacheTag(PLAN_CACHE);
  const now = new Date().toISOString();
  const rows = (await read(db().from(TABLE).select(COLUMNS).eq("state", "confirmed").gt("starts_at", now).order("starts_at", { ascending: true }).limit(24))) as Row[];
  return rows.map(fromRow).filter((plan) => !plan.eventSlug).map(({ id, title, startsAt, endsAt, place, online }) => ({ id, title, startsAt, endsAt, place, online }));
}
