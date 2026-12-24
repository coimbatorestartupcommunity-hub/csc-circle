import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Partner } from "@/lib/finance/event-finance";
import { recordActivity, type SignedInAdmin } from "@/lib/admin/reserved-access";
import { saveFinanceSettings } from "@/lib/finance/finance-api";
import { loadFinanceSettings, reportLogo, type FinanceSettings, type LooseClient, type Organization } from "@/lib/finance/finance-settings";

/**
 * The organizations chosen on the event form are the partners of the event: they share the net amount on the payments
 * page and appear on both financial reports. They are stored once, in event_finance_settings.
 */
const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** Expenses refer to a partner by this key, so an existing key is never changed. */
function newKey(org: Organization, used: Set<string>): string {
  const base = org.slug === "csc-circle" ? "csc" : org.slug.replace(/[^a-z0-9]+/g, "_").slice(0, 36);
  let key = base.length < 2 || base === "other" ? `org_${base}` : base;
  for (let n = 2; used.has(key); n++) key = `${base}_${n}`;
  return key;
}

export interface OrganizerPlan {
  partners: Partner[];
  /** For the event's own "organizer" text. */
  names: string;
  /** Null for a new event. */
  settings: FinanceSettings | null;
  changed: boolean;
}

/**
 * Checks a choice of organizers before the event is saved. It refuses to drop an organizer whose advances or
 * adjustments are already in the event's records, and any change once the event's payments are closed.
 */
export async function planOrganizers(
  eventId: string | null,
  organizationIds: string[],
): Promise<{ error: string; status: number } | { error: null; plan: OrganizerPlan }> {
  const db = createAdminClient() as unknown as LooseClient;
  const ids = [...new Set(organizationIds)];
  const { data, error } = await db
    .from("collaboration_organizations")
    .select("id,name,slug,logo_path")
    .in("id", ids)
    .eq("publication_status", "published");
  if (error) throw new Error(`Could not load the organizations: ${error.message}`);
  const organizations = ids.flatMap((id) => (data as Organization[]).find((o) => o.id === id) ?? []);
  if (organizations.length !== ids.length) {
    return { error: "One of the chosen organizations is no longer available. Refresh the page and choose again.", status: 422 };
  }

  const settings = eventId ? await loadFinanceSettings(eventId) : null;
  const current = settings?.partners ?? [];
  const used = new Set(current.map((p) => p.key));
  const partners = organizations.map((org) => {
    const existing = current.find((p) => (p.organizationId ? p.organizationId === org.id : sameName(p.name, org.name)));
    const key = existing?.key ?? newKey(org, used);
    used.add(key);
    return { key, name: org.name, logo: reportLogo(org.logo_path), organizationId: org.id };
  });
  // CSC hosts the event, so it leads the list whatever the order of the clicks.
  partners.sort((a, b) => Number(b.key === "csc") - Number(a.key === "csc"));

  const removed = current.filter((p) => !partners.some((n) => n.key === p.key));
  const changed = removed.length > 0 || partners.length !== current.length;
  if (changed && settings?.closedAt) {
    return { error: "Payments for this event are closed, so its organizers cannot be changed. Reopen them on the Payments page first.", status: 409 };
  }
  if (removed.length > 0) {
    const { data: entries, error: entryError } = await db
      .from("event_expenses")
      .select("paid_by")
      .eq("event_id", eventId)
      .in("paid_by", removed.map((p) => p.key))
      .or("funding_source.eq.out_of_pocket_advance,entry_type.eq.adjustment");
    if (entryError) throw new Error(`Could not check the organizers' entries: ${entryError.message}`);
    const blocked = removed.find((p) => (entries as { paid_by: string }[]).some((e) => e.paid_by === p.key));
    if (blocked) {
      return { error: `${blocked.name} has advances or adjustments in this event. Remove those entries on the Payments page first.`, status: 409 };
    }
  }
  return { error: null, plan: { partners, names: partners.map((p) => p.name).join(", "), settings, changed } };
}

/** Stores a checked plan. False means it was not saved. */
export async function saveOrganizers(event: { id: string; title: string }, admin: SignedInAdmin, plan: OrganizerPlan): Promise<boolean> {
  if (plan.settings?.closedAt) return true;
  const db = createAdminClient() as unknown as LooseClient;
  const saved = await saveFinanceSettings(db, event.id, {
    partners: plan.partners,
    reimbursed_partners: (plan.settings?.reimbursedPartners ?? []).filter((k) => plan.partners.some((p) => p.key === k)),
  });
  if (saved && plan.changed) await recordActivity(admin, "event.finance.organizers_updated", { type: "event", id: event.id }, { title: event.title, organizers: plan.names });
  return saved;
}

export interface OrganizationChoice {
  id: string;
  name: string;
  slug: string;
  logoPath: string | null;
  organizationType: string;
  description: string | null;
  websiteUrl: string | null;
}

/** What the event form needs: every published organization, the ones chosen for this event, and whether they are locked. */
export async function loadOrganizerChoices(eventId: string | null): Promise<{ organizations: OrganizationChoice[]; selected: string[]; locked: boolean }> {
  const db = createAdminClient() as unknown as LooseClient;
  const { data, error } = await db
    .from("collaboration_organizations")
    .select("id,name,slug,logo_path,organization_type,description,website_url")
    .eq("publication_status", "published")
    .order("name");
  if (error) throw new Error(`Could not load the organizations: ${error.message}`);
  const organizations = (data as (Organization & { organization_type: string; description: string | null; website_url: string | null })[]).map((o) => ({
    id: o.id, name: o.name, slug: o.slug, logoPath: o.logo_path, organizationType: o.organization_type, description: o.description, websiteUrl: o.website_url,
  }));
  if (!eventId) return { organizations, selected: organizations.filter((o) => o.slug === "csc-circle").map((o) => o.id), locked: false };
  const settings = await loadFinanceSettings(eventId);
  return {
    organizations,
    selected: settings.partners.flatMap((p) => p.organizationId ?? organizations.find((o) => sameName(o.name, p.name))?.id ?? []),
    locked: Boolean(settings.closedAt),
  };
}
