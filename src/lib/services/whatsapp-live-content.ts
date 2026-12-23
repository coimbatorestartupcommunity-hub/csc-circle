import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { LISTED_EVENTS } from "@/lib/events/listed";
import { createAdminClient } from "@/lib/supabase/admin";
import { SITE_URL } from "@/lib/services/whatsapp-links";

/** What is on the website right now, read live, so that the WhatsApp assistant never relies on old notes. */

const day = new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", year: "numeric" });
const date = (iso: string | null | undefined) => (iso ? day.format(new Date(iso)) : "");
const short = (text: string | null | undefined, max = 90) => {
  const clean = (text ?? "").replace(/\s+/g, " ").trim();
  return clean.length > max ? `${clean.slice(0, max).replace(/\s+\S*$/, "")}...` : clean;
};

// Some of these tables are newer than the generated database types.
const client = () => createAdminClient() as unknown as SupabaseClient;

type Rows = { data: Array<Record<string, unknown>> | null; error: unknown };

async function rows(query: PromiseLike<unknown>): Promise<Array<Record<string, unknown>> | null> {
  try {
    const { data, error } = (await query) as Rows;
    return error || !Array.isArray(data) ? null : data;
  } catch {
    return null;
  }
}

/** The newest published event highlights, for "no upcoming events" replies. */
export async function latestHighlights(): Promise<{ title: string; url: string } | null> {
  try {
    const found = await rows(
      client().from("community_updates").select("title, slug").eq("publication_status", "published").eq("category", "Event Highlights").order("published_at", { ascending: false }).limit(1),
    );
    const row = found?.[0];
    return row ? { title: String(row.title), url: `${SITE_URL}/updates/${row.slug}` } : null;
  } catch {
    return null;
  }
}

/** A short text block for the assistant's instructions. Sections that could not be read are left out. */
export async function liveContentBlock(): Promise<string> {
  try {
    const db = client();
    const now = new Date().toISOString();
    const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
    const [past, updates, notices, collaborations, resources, opportunities, cancelled] = await Promise.all([
      rows(db.from("events").select("title, slug, starts_at").eq("status", "published").or(LISTED_EVENTS).lt("starts_at", now).order("starts_at", { ascending: false }).limit(3)),
      rows(db.from("community_updates").select("title, slug, category, published_at").eq("publication_status", "published").order("published_at", { ascending: false }).limit(3)),
      rows(db.from("event_notices").select("title, visible_from, visible_until, completed_at").eq("status", "published").is("deleted_at", null).is("completed_at", null).order("display_priority", { ascending: false }).limit(5)),
      rows(db.from("collaborations").select("title, slug, status").eq("publication_status", "published").order("published_at", { ascending: false }).limit(4)),
      rows(db.from("resources").select("title, slug, summary").eq("publication_status", "published").order("published_at", { ascending: false }).limit(4)),
      rows(db.from("opportunities").select("title, slug, organization, deadline").eq("publication_status", "published").is("completed_at", null).order("published_at", { ascending: false }).limit(10)),
      rows(db.from("events").select("title, starts_at").not("cancelled_at", "is", null).gte("starts_at", now).order("starts_at").limit(3)),
    ]);
    const visible = notices?.filter((n) => (!n.visible_from || String(n.visible_from) <= now) && (!n.visible_until || Date.parse(String(n.visible_until)) >= Date.now()));
    const open = opportunities?.filter((o) => !o.deadline || String(o.deadline) >= today).slice(0, 4);
    const list = (name: string, items: string[] | undefined, none: string) => (items ? `${name}: ${items.length ? items.join("; ") : none}` : "");
    return [
      "ON THE WEBSITE NOW (live, newer than the notes)",
      list("- Past events, all over", past?.map((e) => `${short(e.title as string)} (${date(e.starts_at as string)})`), "none"),
      cancelled?.length ? list("- Cancelled events, payments are refunded to the original payment method", cancelled.map((e) => `${short(e.title as string)} (was ${date(e.starts_at as string)})`), "") : "",
      list("- Updates and highlights", updates?.map((u) => `${short(u.title as string)} [${u.category}] ${SITE_URL}/updates/${u.slug}`), "none"),
      list("- Notices", visible?.map((n) => short(n.title as string)), "none at the moment"),
      list("- Collaborations", collaborations?.map((c) => `${short(c.title as string)} (${c.status})`), "none yet"),
      list(`- Resources (exactly ${resources?.length ?? 0}, no others exist)`, resources?.map((r) => `${short(r.title as string)}: ${short(r.summary as string, 160)} ${SITE_URL}/resources/${r.slug}`), "none yet"),
      list("- Open opportunities", open?.map((o) => `${short(o.title as string)}${o.organization ? `, ${o.organization}` : ""}${o.deadline ? `, apply by ${date(o.deadline as string)}` : ""}`), "none listed right now"),
    ]
      .filter(Boolean)
      .join("\n");
  } catch {
    return "";
  }
}
