import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { DEFAULT_PARTNERS, type Partner } from "@/lib/finance/event-finance";

export interface FinanceSettings {
  partners: Partner[];
  pgTaxPaise: number;
  reimbursedPartners: string[];
  reportDate: string | null;
  closedAt: string | null;
}

// The finance tables are newer than the generated Supabase types.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type LooseClient = { from: (table: string) => any };

export function parsePartners(value: unknown): Partner[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((p) =>
    p && typeof p === "object" && typeof p.key === "string" && typeof p.name === "string"
      ? [{ key: p.key, name: p.name, logo: typeof p.logo === "string" ? p.logo : null }]
      : [],
  );
}

/** An event without saved settings is CSC's own, with nothing to deduct and payments open. */
export async function loadFinanceSettings(eventId: string): Promise<FinanceSettings> {
  const db = createAdminClient() as unknown as LooseClient;
  const { data, error } = await db
    .from("event_finance_settings")
    .select("partners,pg_tax_paise,reimbursed_partners,report_date,closed_at")
    .eq("event_id", eventId)
    .maybeSingle();
  if (error) throw new Error(`Could not load the finance settings: ${error.message}`);
  const partners = parsePartners(data?.partners);
  return {
    partners: partners.length ? partners : [...DEFAULT_PARTNERS],
    pgTaxPaise: Number(data?.pg_tax_paise ?? 0),
    reimbursedPartners: (data?.reimbursed_partners as string[] | null) ?? [],
    reportDate: (data?.report_date as string | null) ?? null,
    closedAt: (data?.closed_at as string | null) ?? null,
  };
}

export const LEDGER_CLOSED = "Payments for this event are closed. Reopen them to make changes.";

/** True when Postgres refused a ledger change because the event was closed in the meantime. */
export function isClosedLedgerError(error: { message?: string } | null | undefined): boolean {
  return Boolean(error?.message?.includes("event payments are closed"));
}
