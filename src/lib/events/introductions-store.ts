import "server-only";

import { designationLabels } from "@/lib/content/member-taxonomy";
import { topicsOf, type Topic } from "@/lib/content/topics";
import { matchesFor, type Guest } from "@/lib/events/introductions";
import type { LooseClient } from "@/lib/finance/finance-settings";
import { fetchDiscoverableMember } from "@/lib/services/member/discoverable";
import { createAdminClient } from "@/lib/supabase/admin";
import { read } from "@/lib/supabase/read";
import type { MemberDesignation } from "@/types/member";

const db = () => createAdminClient() as unknown as LooseClient;
/** The names stay visible for two weeks after the event, so that people can still get in touch. */
const AFTERWARDS_MS = 14 * 86_400_000;

export interface Introduction { name: string; role: string | null; startup: string | null; profileUrl: string | null; reasons: string[] }
export interface IntroductionState {
  /** "closed": cancelled, or over for more than two weeks, or over without taking part. */
  phase: "open" | "closed";
  joined: boolean;
  lookingFor: Topic[];
  canHelpWith: Topic[];
  checkedIn: boolean;
  people: Introduction[];
}

interface PassRow { id: string; user_id: string | null; event_id: string; attendee_name: string | null; attendance: string; status: string }
interface ChoiceRow { registration_id: string; looking_for: unknown; can_help_with: unknown }

async function passes(ids: string[]): Promise<PassRow[]> {
  return ids.length ? ((await read(db().from("event_registrations").select("id,user_id,event_id,attendee_name,attendance,status").in("id", ids))) as PassRow[]) : [];
}

/** Everybody at the event who agreed and is checked in. */
async function guestsPresent(eventId: string): Promise<Guest[]> {
  const choices = (await read(db().from("event_introductions").select("registration_id,looking_for,can_help_with").eq("event_id", eventId).limit(1000))) as ChoiceRow[];
  const rows = await passes(choices.map((choice) => choice.registration_id));
  return choices.flatMap((choice) => {
    const pass = rows.find((row) => row.id === choice.registration_id);
    const name = pass?.attendee_name?.trim();
    if (!pass || !name || pass.attendance !== "checked_in" || pass.status === "cancelled") return [];
    return [{ registrationId: pass.id, userId: pass.user_id, name, lookingFor: topicsOf(choice.looking_for), canHelpWith: topicsOf(choice.can_help_with) }];
  });
}

/** What the guest sees on the pass page. The caller has checked that the pass belongs to this person. */
export async function introductionState(registrationId: string, userId: string): Promise<IntroductionState | null> {
  const [pass] = await passes([registrationId]);
  if (!pass) return null;
  const [event, own, profile] = await Promise.all([
    read(db().from("events").select("ends_at,cancelled_at").eq("id", pass.event_id).maybeSingle()) as Promise<{ ends_at: string | null; cancelled_at: string | null } | null>,
    read(db().from("event_introductions").select("registration_id,looking_for,can_help_with").eq("registration_id", registrationId).maybeSingle()) as Promise<ChoiceRow | null>,
    read(db().from("profiles").select("looking_for,can_help_with").eq("id", userId).maybeSingle()) as Promise<{ looking_for: unknown; can_help_with: unknown } | null>,
  ]);
  const over = event?.ends_at ? Date.now() - Date.parse(event.ends_at) : 0;
  const closed = !event || Boolean(event.cancelled_at) || over > AFTERWARDS_MS || (over > 0 && !own);
  // A first visit starts with the choices of the CSC profile.
  const base: IntroductionState = { phase: closed ? "closed" : "open", joined: Boolean(own), lookingFor: topicsOf((own ?? profile)?.looking_for), canHelpWith: topicsOf((own ?? profile)?.can_help_with), checkedIn: pass.attendance === "checked_in", people: [] };
  if (closed || !own || !base.checkedIn) return base;
  const guests = await guestsPresent(pass.event_id);
  const me = guests.find((guest) => guest.registrationId === registrationId);
  if (!me) return base;
  const people = await Promise.all(matchesFor(me, guests).map(async ({ guest, reasons }): Promise<Introduction> => {
    // Role, startup and the link follow what the member shows on the CSC Profiles page.
    const member = guest.userId ? await fetchDiscoverableMember(guest.userId).catch(() => null) : null;
    return { name: guest.name, role: member?.designation ? designationLabels[member.designation as MemberDesignation] ?? null : null, startup: member?.startup_name ?? null, profileUrl: member ? `/members/${member.member_id}` : null, reasons };
  }));
  return { ...base, people };
}

export type JoinResult = "ok" | "missing" | "closed";

export async function joinIntroductions(registrationId: string, choices: { lookingFor: Topic[]; canHelpWith: Topic[] }): Promise<JoinResult> {
  const [pass] = await passes([registrationId]);
  if (!pass || !["confirmed", "checked_in"].includes(pass.status)) return "missing";
  const event = (await read(db().from("events").select("ends_at,cancelled_at").eq("id", pass.event_id).maybeSingle())) as { ends_at: string | null; cancelled_at: string | null } | null;
  if (!event || event.cancelled_at || (event.ends_at && Date.parse(event.ends_at) <= Date.now())) return "closed";
  await read(db().from("event_introductions").upsert({ registration_id: registrationId, event_id: pass.event_id, looking_for: choices.lookingFor, can_help_with: choices.canHelpWith, updated_at: new Date().toISOString() }, { onConflict: "registration_id" }).select("registration_id").single());
  return "ok";
}

export async function leaveIntroductions(registrationId: string): Promise<void> {
  await read(db().from("event_introductions").delete().eq("registration_id", registrationId).select("registration_id"));
}

/** For the hosts at the door: who takes part, and whom each guest should meet. */
export async function introductionsForHosts(eventId: string): Promise<{ joined: number; guests: { name: string; meets: { name: string; reason: string }[] }[] }> {
  const [joined, guests] = await Promise.all([
    read(db().from("event_introductions").select("registration_id").eq("event_id", eventId).limit(1000)) as Promise<unknown[]>,
    guestsPresent(eventId),
  ]);
  return { joined: joined.length, guests: [...guests].sort((a, b) => a.name.localeCompare(b.name)).map((guest) => ({ name: guest.name, meets: matchesFor(guest, guests).map((match) => ({ name: match.guest.name, reason: match.reasons[0] ?? "" })) })) };
}
