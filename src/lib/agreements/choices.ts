import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { parsePartners, type LooseClient } from "@/lib/finance/finance-settings";
import { loadOrganizerChoices, type OrganizationChoice } from "@/lib/finance/event-organizers";
import { formatEventSchedule, getTodayIstDate } from "@/lib/agreements/dates";

/** The facts about an event that an agreement prints, exactly as they are on the event page. */
export interface AgreementEvent {
  id: string;
  name: string;
  /** "19 December 2026 (Saturday), 4:00 pm to 7:00 pm IST" */
  date: string;
  venue: string;
  isFree: boolean;
  /** "INR 799", empty for a free event. */
  entryFee: string;
  organizationIds: string[];
}

interface EventRow {
  id: string;
  title: string;
  starts_at: string;
  ends_at: string | null;
  venue: string | null;
  location: string | null;
  admission: string;
  price_minor: number | null;
  price_per_attendee: number | null;
}

const FIELDS = "id,title,starts_at,ends_at,venue,location,admission,price_minor,price_per_attendee";

const indianClock = (iso: string) => new Date(iso).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: "Asia/Kolkata" });

function schedule(startsAt: string, endsAt: string | null): string {
  const day = getTodayIstDate(new Date(startsAt));
  if (!endsAt) return formatEventSchedule(day, indianClock(startsAt));
  const lastDay = getTodayIstDate(new Date(endsAt));
  if (lastDay === day) return formatEventSchedule(day, indianClock(startsAt), indianClock(endsAt));
  return `${formatEventSchedule(day, indianClock(startsAt))}, until ${formatEventSchedule(lastDay)}`;
}

function toAgreementEvent(row: EventRow, organizationIds: string[]): AgreementEvent {
  const price = Number(row.price_minor) > 0 ? Number(row.price_minor) / 100 : Number(row.price_per_attendee ?? 0);
  const isFree = row.admission !== "paid";
  return {
    id: row.id,
    name: row.title,
    date: schedule(row.starts_at, row.ends_at),
    venue: row.venue?.trim() || row.location?.trim() || "",
    isFree,
    entryFee: !isFree && price > 0 ? `INR ${price.toLocaleString("en-IN")}` : "",
    organizationIds,
  };
}

export async function loadAgreementEvent(id: string): Promise<AgreementEvent | null> {
  const { data, error } = await (createAdminClient() as unknown as LooseClient).from("events").select(FIELDS).eq("id", id).maybeSingle();
  if (error) throw new Error(`Could not load the event: ${error.message}`);
  return data ? toAgreementEvent(data as EventRow, []) : null;
}

/** What the agreement form offers: every saved organisation with its logo, and the newest events with their organisers. */
export async function loadAgreementChoices(): Promise<{ organizations: OrganizationChoice[]; events: AgreementEvent[] }> {
  const db = createAdminClient() as unknown as LooseClient;
  const [{ organizations }, events, settings] = await Promise.all([
    loadOrganizerChoices(null),
    db.from("events").select(FIELDS).is("cancelled_at", null).order("starts_at", { ascending: false }).limit(30),
    db.from("event_finance_settings").select("event_id,partners"),
  ]);
  if (events.error) throw new Error(`Could not load the events: ${events.error.message}`);
  if (settings.error) throw new Error(`Could not load the organisers: ${settings.error.message}`);
  const partners = new Map((settings.data as { event_id: string; partners: unknown }[]).map((row) => [row.event_id, parsePartners(row.partners)]));
  return {
    organizations,
    events: (events.data as EventRow[]).map((row) =>
      toAgreementEvent(row, (partners.get(row.id) ?? []).flatMap((p) => p.organizationId ?? organizations.find((o) => o.name.toLowerCase() === p.name.toLowerCase())?.id ?? []))),
  };
}

/** The names of the chosen organisations, in the order of the choice. Null when one of them no longer exists. */
export async function organizationNames(ids: string[]): Promise<{ id: string; name: string; slug: string }[] | null> {
  if (!ids.length) return [];
  const { data, error } = await (createAdminClient() as unknown as LooseClient)
    .from("collaboration_organizations").select("id,name,slug").in("id", ids).eq("publication_status", "published");
  if (error) throw new Error(`Could not load the organisations: ${error.message}`);
  const found = data as { id: string; name: string; slug: string }[];
  const ordered = ids.flatMap((id) => found.find((org) => org.id === id) ?? []);
  return ordered.length === ids.length ? ordered : null;
}
