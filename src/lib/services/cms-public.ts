import "server-only";

import { createClient as createSupabaseClient } from "@supabase/supabase-js";
import { connection } from "next/server";
import type { OpportunityRecord } from "@/types/cms";
import { cachedPublic } from "@/lib/redis/cache";
import { read } from "@/lib/supabase/read";

/** Anon client WITHOUT the generated Database generic so the new CMS tables are
 *  queryable before types are regenerated. RLS restricts anon reads to published. */
function anon() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) return null;
  return createSupabaseClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

type Row = Record<string, unknown>;
const str = (v: unknown): string | null => (typeof v === "string" && v.length ? v : null);
const indiaToday = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());

// Deliberately exclude audit data and private storage/administrative fields
// from anonymous Supabase reads. Media and downloads are served by routes that
// re-check the record's current publication state.
const OPPORTUNITY_PUBLIC_FIELDS = "id,slug,title,category,summary,description,organization,audience,eligibility,skills,location,participation_mode,starts_on,deadline,ends_on,application_url,application_instructions,contact,banner_path,org_logo_path,source,seo_title,meta_description,publication_status,published_at,updated_at";

/** A list that cannot be read is `null`, and its page or section says so. A single record throws: it must not look like a wrong address. */
function unavailable(error: unknown): null {
  console.error("[cms]", error instanceof Error ? error.message : error);
  return null;
}

/** Build the public serving URL for a CMS media object (image stored privately). */
export function cmsImageUrl(path: string | null | undefined): string | null {
  return path ? `/api/cms/image?path=${encodeURIComponent(path)}` : null;
}

function mapOpportunity(r: Row): OpportunityRecord {
  return {
    id: String(r.id),
    slug: String(r.slug),
    title: String(r.title ?? "Opportunity"),
    category: String(r.category ?? "Community Programs"),
    summary: str(r.summary),
    description: str(r.description),
    organization: str(r.organization),
    audience: str(r.audience),
    eligibility: str(r.eligibility),
    skills: str(r.skills),
    location: str(r.location),
    participationMode: (str(r.participation_mode) as OpportunityRecord["participationMode"]) ?? null,
    startsOn: str(r.starts_on),
    deadline: str(r.deadline),
    endsOn: str(r.ends_on),
    applicationUrl: str(r.application_url),
    applicationInstructions: str(r.application_instructions),
    contact: str(r.contact),
    bannerPath: str(r.banner_path),
    orgLogoPath: str(r.org_logo_path),
    source: str(r.source),
    organizationVerified: Boolean(r.organization_verified),
    publicationConsent: Boolean(r.publication_consent),
    seoTitle: str(r.seo_title),
    metaDescription: str(r.meta_description),
    status: (str(r.publication_status) as OpportunityRecord["status"]) ?? "draft",
    publishedAt: str(r.published_at),
    updatedAt: str(r.updated_at),
  };
}

/** Published and not past its deadline (expired opportunities are not "active"). */
export async function listPublishedOpportunities(): Promise<OpportunityRecord[] | null> {
  await connection();
  return cachedPublic("opportunities", "list", async () => {
    const db = anon();
    if (!db) return null;
    const today = indiaToday();
    const data = await read(db.from("opportunities").select(OPPORTUNITY_PUBLIC_FIELDS).eq("publication_status", "published").or(`deadline.is.null,deadline.gte.${today}`).order("deadline", { ascending: true, nullsFirst: false }).limit(60));
    return (data as Row[]).map(mapOpportunity);
  }).catch(unavailable);
}

export async function getPublishedOpportunity(slug: string): Promise<OpportunityRecord | null> {
  await connection();
  return cachedPublic("opportunities", slug, async () => {
    const db = anon();
    if (!db) return null;
    const today = indiaToday();
    const data = await read(db.from("opportunities").select(OPPORTUNITY_PUBLIC_FIELDS).eq("slug", slug).eq("publication_status", "published").or(`deadline.is.null,deadline.gte.${today}`).maybeSingle());
    return data ? mapOpportunity(data as Row) : null;
  });
}
