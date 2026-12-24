import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import type { AdminRole } from "@/lib/admin/permissions";
import { tidyName } from "@/lib/finance/attendees";
import { createAdminClient } from "@/lib/supabase/admin";

export interface Administrator {
  userId: string;
  name: string;
  email: string;
  roles: AdminRole[];
  since: string;
  lastSignIn: string | null;
}

/** Everyone who can open the admin area, the Super Admin first. */
export async function listAdministrators(): Promise<Administrator[]> {
  const admin = createAdminClient();
  const db = admin as unknown as SupabaseClient;
  const { data, error } = await db.from("admin_roles").select("user_id,role,created_at").order("created_at", { ascending: true });
  if (error) throw new Error(error.message);
  const people = new Map<string, { roles: AdminRole[]; since: string }>();
  for (const row of data as { user_id: string; role: AdminRole; created_at: string }[]) {
    const person = people.get(row.user_id);
    if (person) person.roles.push(row.role);
    else people.set(row.user_id, { roles: [row.role], since: row.created_at });
  }
  const { data: profiles } = await db.from("profiles").select("id,full_name").in("id", [...people.keys()]);
  const names = new Map((profiles ?? []).map((profile) => [profile.id as string, (profile.full_name as string | null) ?? ""]));
  const list = await Promise.all([...people].map(async ([userId, { roles, since }]) => {
    const user = (await admin.auth.admin.getUserById(userId)).data.user;
    return { userId, name: tidyName(names.get(userId) || user?.email || "") || "Administrator", email: user?.email ?? "", roles, since, lastSignIn: user?.last_sign_in_at ?? null };
  }));
  return list.sort((a, b) => Number(b.roles.includes("super_admin")) - Number(a.roles.includes("super_admin")) || a.name.localeCompare(b.name));
}
