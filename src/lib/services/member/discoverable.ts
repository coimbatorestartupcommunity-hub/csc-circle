import "server-only";

import { createAdminClient } from "@/lib/supabase/admin";
import type { Database } from "@/lib/supabase/database.types";

type Functions = Database["public"]["Functions"];
export type DiscoverableMemberRow = Functions["list_discoverable_members"]["Returns"][number] & {
  startup_website?: string | null;
};

const text = (value: string | null) => value?.trim() || null;

function toMember<T extends DiscoverableMemberRow>(row: T): T {
  return {
    ...row,
    display_name: row.display_name.trim(),
    city: text(row.city),
    designation: text(row.designation),
    startup_name: text(row.startup_name),
    skills: row.skills ?? [],
  };
}

/** The public Member Directory. The database decides who is listed and which details a member shows. */
export async function fetchDiscoverableMembers(options: {
  search?: string;
  limit?: number;
  offset?: number;
}): Promise<DiscoverableMemberRow[]> {
  const { data, error } = await createAdminClient().rpc("list_discoverable_members", {
    p_search: (options.search ?? "").trim().slice(0, 80),
    p_limit: Math.max(1, Math.min(options.limit ?? 50, 100)),
    p_offset: Math.max(0, options.offset ?? 0),
  });
  if (error) throw new Error(`Member directory could not be read: ${error.message}`);
  return data.map(toMember);
}

/** One member of the directory, or null when the member is not listed there. */
export async function fetchDiscoverableMember(memberId: string): Promise<DiscoverableMemberRow | null> {
  if (!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(memberId)) return null;
  const { data, error } = await createAdminClient().rpc("get_discoverable_member", { p_member_id: memberId });
  if (error) throw new Error(`Member profile could not be read: ${error.message}`);
  return data[0] ? toMember(data[0]) : null;
}
