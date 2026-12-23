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

/** An organization from the shared list that collaborations and events choose from. */
export interface Organization {
  id: string;
  name: string;
  slug: string;
  logo_path: string | null;
}

/**
 * Circular versions of these exact logo files, prepared for the approved report design. A replaced logo is stored
 * under a new path, so the report then uses the new one.
 */
const REPORT_LOGOS: Record<string, string> = {
  "/brand/csc-logo.png": "builtin:csc",
  "collaboration-logos/61196fed-ab86-4a0e-b521-52417695bf45.webp": "builtin:rotaract-texcity",
  "collaboration-logos/9db9f0a3-f934-4bfa-92d0-e7770667ab5f.webp": "builtin:she-builds-coimbatore",
  "collaboration-logos/1e56a688-25b9-48f9-8d92-19186e02ffdc.webp": "builtin:lit",
};

export function reportLogo(logoPath: string | null): string | null {
  return logoPath ? (REPORT_LOGOS[logoPath] ?? logoPath) : null;
}

export function parsePartners(value: unknown): Partner[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((p) =>
    p && typeof p === "object" && typeof p.key === "string" && typeof p.name === "string"
      ? [{
          key: p.key,
          name: p.name,
          logo: typeof p.logo === "string" ? p.logo : null,
          ...(typeof p.organizationId === "string" ? { organizationId: p.organizationId } : {}),
        }]
      : [],
  );
}

/**
 * Partners follow their organization's current logo, and its current name until the event's payments are closed.
 * After that the name stays as it was when the event was settled.
 */
async function withCurrentDetails(db: LooseClient, partners: Partner[], closed: boolean): Promise<Partner[]> {
  const ids = partners.flatMap((p) => (p.organizationId ? [p.organizationId] : []));
  if (ids.length === 0) return partners;
  const { data, error } = await db.from("collaboration_organizations").select("id,name,slug,logo_path").in("id", ids);
  if (error) {
    console.warn("[finance] organization details unavailable, using the saved ones:", error.message);
    return partners;
  }
  const byId = new Map((data as Organization[]).map((o) => [o.id, o]));
  return partners.map((p) => {
    const org = p.organizationId ? byId.get(p.organizationId) : undefined;
    return org ? { ...p, name: closed ? p.name : org.name, logo: reportLogo(org.logo_path) } : p;
  });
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
  const partners = await withCurrentDetails(db, parsePartners(data?.partners), Boolean(data?.closed_at));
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
