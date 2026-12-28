import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { LISTED_EVENTS } from "@/lib/events/listed";
import { createAdminClient } from "@/lib/supabase/admin";
import { SITE_URL } from "@/lib/services/whatsapp-links";

/** What is on the website right now, read live, so that the WhatsApp assistant never relies on old notes. */

const day = new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", year: "numeric" });
const date = (iso: string | null | undefined) => (iso ? day.format(new Date(iso)) : "");
const short = (text: string | null | undefined, max = 60) => {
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

/** The newest event that is over, for "no upcoming events" replies. */
export async function latestPastEvent(): Promise<{ title: string; url: string } | null> {
  try {
    const found = await rows(
      client().from("events").select("title, slug").eq("status", "published").or(LISTED_EVENTS).is("cancelled_at", null).lt("starts_at", new Date().toISOString()).order("starts_at", { ascending: false }).limit(1),
    );
    const row = found?.[0];
    return row ? { title: String(row.title), url: `${SITE_URL}/events/${row.slug}` } : null;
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
    const [numbers, past, notices, collaborations, opportunities, cancelled, planned] = await Promise.all([
      rows(db.rpc("csc_community_numbers")),
      rows(db.from("events").select("title, slug, starts_at").eq("status", "published").or(LISTED_EVENTS).lt("starts_at", now).order("starts_at", { ascending: false }).limit(2)),
      rows(db.from("event_notices").select("title, visible_from, visible_until, completed_at").eq("status", "published").is("deleted_at", null).is("completed_at", null).order("display_priority", { ascending: false }).limit(5)),
      rows(db.from("collaborations").select("title, slug, status").eq("publication_status", "published").order("published_at", { ascending: false }).limit(3)),
      rows(db.from("opportunities").select("title, slug, organization, deadline").eq("publication_status", "published").is("completed_at", null).order("published_at", { ascending: false }).limit(10)),
      rows(db.from("events").select("title, starts_at").not("cancelled_at", "is", null).gte("starts_at", now).order("starts_at").limit(3)),
      rows(db.from("event_plans").select("title, starts_at, place").eq("state", "confirmed").is("event_id", null).gt("starts_at", now).order("starts_at").limit(3)),
    ]);
    const visible = notices?.filter((n) => (!n.visible_from || String(n.visible_from) <= now) && (!n.visible_until || Date.parse(String(n.visible_until)) >= Date.now()));
    const open = opportunities?.filter((o) => !o.deadline || String(o.deadline) >= today).slice(0, 3);
    const list = (name: string, items: string[] | undefined, none: string) => (items ? `${name}: ${items.length ? items.join("; ") : none}` : "");
    return [
      "ON THE WEBSITE NOW (live, newer than the notes)",
      numbers?.[0] ? `- Community so far: ${numbers[0].members} active members, ${numbers[0].events} events, ${numbers[0].guests} guests` : "",
      list("- Past events, all over", past?.map((e) => `${short(e.title as string)} (${date(e.starts_at as string)})`), "none"),
      cancelled?.length ? list("- Cancelled events, payments are refunded to the original payment method", cancelled.map((e) => `${short(e.title as string)} (was ${date(e.starts_at as string)})`), "") : "",
      list("- Confirmed dates, booking is not open yet", planned?.map((p) => `${short(p.title as string)} (${date(p.starts_at as string)}${p.place ? `, ${p.place}` : ""})`), "none yet. Say so; never list public holidays or other dates"),
      list("- Notices", visible?.map((n) => short(n.title as string)), "none at the moment"),
      list("- Collaborations", collaborations?.map((c) => `${short(c.title as string)} (${c.status})`), "none yet"),
      list("- Open opportunities", open?.map((o) => `${short(o.title as string)}${o.organization ? `, ${o.organization}` : ""}${o.deadline ? `, apply by ${date(o.deadline as string)}` : ""}`), "none listed right now"),
    ]
      .filter(Boolean)
      .join("\n");
  } catch {
    return "";
  }
}
