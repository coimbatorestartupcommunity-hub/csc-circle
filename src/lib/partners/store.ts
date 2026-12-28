import "server-only";

import type { LooseClient } from "@/lib/finance/finance-settings";
import { PARTNER_PLACES, type PartnerContact, type PartnerForm, type PartnerState } from "@/lib/partners/rules";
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

const KINDS: [RegExp, PartnerContact["kind"]][] = [[/college|e-cell/i, "college"], [/community/i, "community"], [/incubator/i, "incubator"], [/industry association/i, "industry"]];

/** Somebody proposed a collaboration on the website. A problem here never stops the proposal itself, which is saved already. */
export async function addPartnerFromProposal(proposal: { organizationName: string; category: string; district?: string; reason: string; representativeName: string; email: string; phone: string; website?: string | null }): Promise<void> {
  const place = PARTNER_PLACES.find((one) => one === proposal.district) ?? "Other";
  const { error } = await db().from(TABLE).insert({
    name: proposal.organizationName.trim().slice(0, 140), kind: KINDS.find(([words]) => words.test(proposal.category))?.[1] ?? "company", place,
    about: `${proposal.representativeName.trim()} (${proposal.category}): ${proposal.reason.replace(/\s+/g, " ").trim()}`.slice(0, 500),
    email: proposal.email.trim().slice(0, 254), phone: proposal.phone.replace(/[^\d\s+()/-]/g, "").trim().slice(0, 40), link: proposal.website?.startsWith("https://") ? proposal.website.slice(0, 300) : "",
    priority: true, state: "answered", next_step: "Answer their proposal from the website (Collaborations page)",
  });
  // The organisation is in the list already: the team knows it.
  if (error && error.code !== "23505") console.error("[partners] a proposal was not added:", error.message);
}
