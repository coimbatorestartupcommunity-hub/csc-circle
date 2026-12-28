import "server-only";

import { cacheLife, cacheTag } from "next/cache";
import type { LooseRpc } from "@/lib/supabase/loose-rpc";
import { tidyName } from "@/lib/finance/attendees";
import { createAnonClient } from "@/lib/supabase/anon";
import { read } from "@/lib/supabase/read";

/**
 * Public facts about the community, counted by the database. The pages that show them are built once and renewed about once an
 * hour, so a visit costs nothing. A failed read throws and is not kept.
 */
export interface CommunityNumbers { members: number; events: number; guests: number; cities: number }
export interface MemberFace { memberId: string; name: string }
export interface PastEvent { id: string; title: string; startsAt: string; online: boolean; guests: number; href: string; hasStory: boolean }

async function ask<Row>(name: string, values: Record<string, unknown> = {}): Promise<Row[]> {
  const client = createAnonClient() as unknown as LooseRpc | null;
  if (!client) return [];
  return ((await read(client.rpc(name, values))) ?? []) as Row[];
}

export async function communityNumbers(): Promise<CommunityNumbers | null> {
  "use cache";
  cacheLife("hours");
  cacheTag("events", "community-numbers");
  return (await ask<CommunityNumbers>("csc_community_numbers"))[0] ?? null;
}

/** Only members who show their photo on the public CSC Profile. */
export async function memberFaces(limit: number): Promise<MemberFace[]> {
  "use cache";
  cacheLife("hours");
  cacheTag("directory");
  return (await ask<{ member_id: string; display_name: string }>("csc_member_faces", { p_limit: limit })).map((row) => ({ memberId: row.member_id, name: tidyName(row.display_name) }));
}

export async function pastEvents(limit: number): Promise<PastEvent[]> {
  "use cache";
  cacheLife("hours");
  cacheTag("events", "collaborations");
  const rows = await ask<{ id: string; title: string; slug: string; starts_at: string; online: boolean; guests: number; story: string | null }>("csc_past_events", { p_limit: limit });
  return rows.map((row) => ({ id: row.id, title: row.title, startsAt: row.starts_at, online: row.online, guests: row.guests, href: row.story ? `/collaborations/${row.story}` : `/events/${row.slug}`, hasStory: row.story !== null }));
}
