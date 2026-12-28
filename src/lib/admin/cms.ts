import "server-only";

import { randomUUID } from "node:crypto";
import { createAdminClient } from "@/lib/supabase/admin";
import { read } from "@/lib/supabase/read";
import type { OpportunitySaveValues } from "@/lib/validations/cms";
import type { OpportunityRecord } from "@/types/cms";

type Row = Record<string, unknown>;
type Action = "publish" | "unpublish" | "archive" | "delete";

// The admin (service-role) client is used only inside routes/pages that have
// already verified getAdminContext + can(context, "content.manage").
function db() {
  return createAdminClient() as unknown as {
    from: (t: string) => any; // eslint-disable-line @typescript-eslint/no-explicit-any
  };
}

async function validPrivateCmsImage(path: unknown): Promise<boolean> {
  if (typeof path !== "string" || !/^opportunity-media\/[0-9a-f-]{36}\.webp$/i.test(path)) return false;
  try {
    const { data, error } = await createAdminClient().storage.from("member-portraits").download(path);
    if (error || !data) return false;
    const header = new Uint8Array(await data.slice(0, 12).arrayBuffer());
    return new TextDecoder().decode(header.slice(0, 4)) === "RIFF" && new TextDecoder().decode(header.slice(8, 12)) === "WEBP";
  } catch { return false; }
}

async function audit(action: string, actorId: string | null, targetType: string, targetId: string, after: Record<string, unknown>) {
  try {
    await db().from("audit_logs").insert({ action, actor_id: actorId, target_type: targetType, target_id: targetId, after, correlation_id: randomUUID() });
  } catch { /* audit must never block the operation */ }
}

/* ------------------------------ Opportunities ------------------------------ */

function opportunityRow(v: OpportunitySaveValues, userId: string) {
  return {
    slug: v.slug, title: v.title, category: v.category, summary: v.summary, description: v.description,
    organization: v.organization, audience: v.audience, eligibility: v.eligibility, skills: v.skills,
    location: v.location, participation_mode: v.participationMode, starts_on: v.startsOn, deadline: v.deadline,
    ends_on: v.endsOn, application_url: v.applicationUrl, application_instructions: v.applicationInstructions,
    contact: v.contact, banner_path: v.bannerPath, org_logo_path: v.orgLogoPath, source: v.source,
    organization_verified: v.organizationVerified, publication_consent: v.publicationConsent,
    seo_title: v.seoTitle, meta_description: v.metaDescription, updated_by: userId,
  };
}

export async function saveOpportunity(v: OpportunitySaveValues, userId: string): Promise<{ id: string; slug: string } | { error: string }> {
  const row = opportunityRow(v, userId);
  if (v.id) {
    const { data, error } = await db().from("opportunities").update(row).eq("id", v.id).select("id,slug").maybeSingle();
    if (error || !data) return { error: error?.code === "23505" ? "An opportunity with this slug already exists." : "The opportunity could not be saved." };
    await audit("opportunity.updated", userId, "opportunity", data.id, { slug: data.slug });
    return { id: data.id, slug: data.slug };
  }
  const { data, error } = await db().from("opportunities").insert({ ...row, created_by: userId }).select("id,slug").maybeSingle();
  if (error || !data) return { error: error?.code === "23505" ? "An opportunity with this slug already exists." : "The opportunity could not be created." };
  await audit("opportunity.created", userId, "opportunity", data.id, { slug: data.slug });
  return { id: data.id, slug: data.slug };
}

export async function setOpportunityStatus(id: string, action: Action, userId: string): Promise<{ ok: true; wasFirst: boolean; slug: string } | { error: string }> {
  if (action === "delete") {
    const { data: existing } = await db().from("opportunities").select("slug").eq("id", id).neq("publication_status", "published").maybeSingle();
    if (!existing) return { error: "Only non-published opportunities can be deleted." };
    const { error } = await db().from("opportunities").delete().eq("id", id).neq("publication_status", "published");
    if (error) return { error: "Only non-published opportunities can be deleted." };
    await audit("opportunity.deleted", userId, "opportunity", id, {});
    return { ok: true, wasFirst: false, slug: existing.slug };
  }
  const { data: opportunity } = await db().from("opportunities").select("slug,title,summary,description,organization,source,organization_verified,publication_consent,application_url,application_instructions,contact,deadline,starts_on,ends_on,banner_path,org_logo_path").eq("id", id).maybeSingle();
  if (!opportunity) return { error: "Opportunity not found." };
  if (action === "publish") {
    const issues: string[] = [];
    if (String(opportunity.title ?? "").trim().length < 3 || String(opportunity.summary ?? "").trim().length < 5 || String(opportunity.description ?? "").trim().length < 20) issues.push("Add a title, short summary and detailed description.");
    if (!String(opportunity.organization ?? "").trim() || !String(opportunity.source ?? "").trim()) issues.push("Add the organization and its verified source.");
    if (!opportunity.organization_verified) issues.push("Confirm that the organization and opportunity have been verified.");
    if (!opportunity.publication_consent) issues.push("Confirm permission to publish this opportunity.");
    if (!opportunity.application_url && !opportunity.application_instructions && !opportunity.contact) issues.push("Add an application link, instructions or authorized contact.");
    const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());
    if (opportunity.deadline && String(opportunity.deadline) < today) issues.push("This opportunity has expired and cannot be published as active.");
    if (opportunity.starts_on && opportunity.ends_on && String(opportunity.ends_on) < String(opportunity.starts_on)) issues.push("The end date cannot be earlier than the start date.");
    if (issues.length) return { error: issues.join(" ") };
    const mediaPaths = [opportunity.banner_path, opportunity.org_logo_path].filter(Boolean);
    if (mediaPaths.length && !(await Promise.all(mediaPaths.map(validPrivateCmsImage))).every(Boolean)) return { error: "One or more uploaded images are unavailable. Upload them again before publishing." };
  }
  const patch =
    action === "publish" ? { publication_status: "published", published_at: new Date().toISOString(), archived_at: null, updated_by: userId }
    : action === "unpublish" ? { publication_status: "draft", published_at: null, updated_by: userId }
    : { publication_status: "archived", archived_at: new Date().toISOString(), updated_by: userId };
  let wasFirst = false;
  if (action === "publish") {
    const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());
    const { count } = await db().from("opportunities").select("id", { count: "exact", head: true }).eq("publication_status", "published").or(`deadline.is.null,deadline.gte.${today}`);
    wasFirst = (count ?? 0) === 0;
  }
  const { data, error } = await db().from("opportunities").update(patch).eq("id", id).select("id").maybeSingle();
  if (error || !data) return { error: "The opportunity status could not be updated." };
  await audit(`opportunity.${action}`, userId, "opportunity", id, {});
  return { ok: true, wasFirst, slug: String(opportunity.slug) };
}

/* ------------------------------- Admin reads ------------------------------- */

const s = (v: unknown) => (typeof v === "string" && v.length ? v : null);

export async function listOpportunitiesAdmin(): Promise<OpportunityRecord[]> {
  const data = await read(db().from("opportunities").select("*").order("updated_at", { ascending: false }).limit(200));
  return (data as Row[]).map(mapOpportunityAdmin);
}
export async function getOpportunityAdmin(id: string): Promise<OpportunityRecord | null> {
  const data = await read(db().from("opportunities").select("*").eq("id", id).maybeSingle());
  return data ? mapOpportunityAdmin(data as Row) : null;
}

function mapOpportunityAdmin(r: Row): OpportunityRecord {
  return {
    id: String(r.id), slug: String(r.slug), title: String(r.title ?? ""), category: String(r.category ?? ""), summary: s(r.summary),
    description: s(r.description), organization: s(r.organization), audience: s(r.audience), eligibility: s(r.eligibility), skills: s(r.skills),
    location: s(r.location), participationMode: (s(r.participation_mode) as OpportunityRecord["participationMode"]) ?? null,
    startsOn: s(r.starts_on), deadline: s(r.deadline), endsOn: s(r.ends_on), applicationUrl: s(r.application_url),
    applicationInstructions: s(r.application_instructions), contact: s(r.contact), bannerPath: s(r.banner_path), orgLogoPath: s(r.org_logo_path),
    source: s(r.source), organizationVerified: Boolean(r.organization_verified), publicationConsent: Boolean(r.publication_consent),
    seoTitle: s(r.seo_title), metaDescription: s(r.meta_description), status: (s(r.publication_status) as OpportunityRecord["status"]) ?? "draft",
    publishedAt: s(r.published_at), updatedAt: s(r.updated_at),
  };
}
