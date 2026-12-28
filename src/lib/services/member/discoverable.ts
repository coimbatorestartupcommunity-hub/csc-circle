import "server-only";

import { topicsOf, type Topic } from "@/lib/content/topics";
import type { LooseRpc } from "@/lib/supabase/loose-rpc";
import { createAdminClient } from "@/lib/supabase/admin";

/** One member as everybody may see them. The database leaves out what the member has hidden. */
export interface DiscoverableMember {
  member_id: string;
  display_name: string;
  city: string | null;
  designation: string | null;
  about_me: string | null;
  skills: string[];
  startup_name: string | null;
  startup_slug: string | null;
  startup_website?: string | null;
  startup_industry?: string | null;
  whatsapp: string | null;
  has_photo: boolean;
  member_number: string | null;
  membership_status: string | null;
  looking_for: Topic[];
  can_help_with: Topic[];
}

export interface MemberFilters { cities: string[]; industries: string[]; skills: string[]; lookingFor: Topic[]; canHelpWith: Topic[] }
export interface MemberQuery { search?: string; roles?: string[] | null; city?: string; industry?: string; skill?: string; lookingFor?: string; canHelpWith?: string; limit?: number; offset?: number }

const text = (value: unknown) => (typeof value === "string" ? value.trim() : "") || null;
const words = (value: unknown) => (Array.isArray(value) ? value.filter((one): one is string => typeof one === "string") : []);
const short = (value: string | undefined) => (value ?? "").trim().slice(0, 80);
const rpc = (name: string, values: Record<string, unknown>) => (createAdminClient() as unknown as LooseRpc).rpc(name, values);

type Row = Record<string, unknown>;
const toMember = (row: Row): DiscoverableMember => ({
  member_id: String(row.member_id), display_name: String(row.display_name ?? "").trim(), city: text(row.city), designation: text(row.designation), about_me: text(row.about_me), skills: words(row.skills),
  startup_name: text(row.startup_name), startup_slug: text(row.startup_slug), startup_website: text(row.startup_website), startup_industry: text(row.startup_industry), whatsapp: text(row.whatsapp),
  has_photo: row.has_photo === true, member_number: text(row.member_number), membership_status: text(row.membership_status), looking_for: topicsOf(row.looking_for), can_help_with: topicsOf(row.can_help_with),
});

/** The public CSC Profiles page. The database decides who is listed and which details a member shows. */
export async function fetchDiscoverableMembers(query: MemberQuery): Promise<{ members: DiscoverableMember[]; total: number }> {
  const { data, error } = await rpc("list_discoverable_members", {
    p_search: short(query.search), p_limit: Math.max(1, Math.min(query.limit ?? 50, 100)), p_offset: Math.max(0, query.offset ?? 0),
    p_roles: query.roles?.length ? query.roles : null, p_city: short(query.city), p_industry: short(query.industry), p_skill: short(query.skill), p_looking_for: short(query.lookingFor), p_can_help: short(query.canHelpWith),
  });
  if (error) throw new Error(`Member directory could not be read: ${error.message}`);
  const rows = (data ?? []) as Row[];
  return { members: rows.map(toMember), total: Number(rows[0]?.total ?? 0) };
}

/** What the filters offer: only what at least one listed member shows. */
export async function fetchMemberFilters(): Promise<MemberFilters> {
  const { data, error } = await rpc("member_directory_filters", {});
  if (error) throw new Error(`Member filters could not be read: ${error.message}`);
  const found = (data ?? {}) as Row;
  return { cities: words(found.cities), industries: words(found.industries), skills: words(found.skills), lookingFor: topicsOf(found.lookingFor), canHelpWith: topicsOf(found.canHelpWith) };
}

/** One member of the directory, or null when the member is not listed there. */
export async function fetchDiscoverableMember(memberId: string): Promise<DiscoverableMember | null> {
  if (!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(memberId)) return null;
  const { data, error } = await rpc("get_discoverable_member", { p_member_id: memberId });
  if (error) throw new Error(`Member profile could not be read: ${error.message}`);
  const row = ((data ?? []) as Row[])[0];
  return row ? toMember(row) : null;
}
