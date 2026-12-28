import "server-only";

import type { LooseClient } from "@/lib/finance/finance-settings";
import type { PartnerContact, PartnerForm, PartnerState } from "@/lib/partners/rules";
import { createAdminClient } from "@/lib/supabase/admin";
import { read } from "@/lib/supabase/read";

const TABLE = "partner_contacts";
const COLUMNS = "id,name,kind,place,about,email,phone,link,instagram,priority,responsible,state,next_step,next_step_on";
const db = () => createAdminClient() as unknown as LooseClient;

type Row = Omit<PartnerContact, "nextStep" | "nextStepOn"> & { next_step: string; next_step_on: string | null };
const fromRow = ({ next_step, next_step_on, ...row }: Row): PartnerContact => ({ ...row, nextStep: next_step, nextStepOn: next_step_on });
const toRow = ({ nextStep, nextStepOn, ...values }: PartnerForm) => ({ ...values, next_step: nextStep, next_step_on: nextStepOn });

/** The most important contacts first, then by name. */
export async function listPartners(): Promise<PartnerContact[]> {
  const rows = (await read(db().from(TABLE).select(COLUMNS).order("name", { ascending: true }).limit(1000))) as Row[];
  return rows.map(fromRow).sort((a, b) => Number(b.priority) - Number(a.priority));
}

export type Saved = "ok" | "gone" | "double";

export async function savePartner(id: string | null, values: PartnerForm, userId: string): Promise<{ result: Saved; id: string }> {
  const change = id
    ? db().from(TABLE).update({ ...toRow(values), updated_at: new Date().toISOString() }).eq("id", id)
    : db().from(TABLE).insert({ ...toRow(values), created_by: userId });
  const { data, error } = await change.select("id").maybeSingle();
  if (error?.code === "23505") return { result: "double", id: "" };
  if (error) throw new Error(error.message);
  return data ? { result: "ok", id: String(data.id) } : { result: "gone", id: "" };
}

export async function setPartnerState(id: string, state: PartnerState): Promise<string | null> {
  const row = (await read(db().from(TABLE).update({ state, updated_at: new Date().toISOString() }).eq("id", id).select("name").maybeSingle())) as { name: string } | null;
  return row?.name ?? null;
}

export async function deletePartner(id: string): Promise<string | null> {
  const row = (await read(db().from(TABLE).delete().eq("id", id).select("name").maybeSingle())) as { name: string } | null;
  return row?.name ?? null;
}
