import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import { ASSIGNABLE_ROLES } from "@/lib/admin/permissions";
import { reservedAccess } from "@/lib/admin/reserved-access";
import { authResponse, readAuthBody } from "@/lib/auth/http";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

const schema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("change"), userId: z.uuid(), role: z.enum(ASSIGNABLE_ROLES) }),
  z.object({ action: z.literal("remove"), userId: z.uuid() }),
]);

function refused(code: string | undefined): Response {
  if (code === "23514") return authResponse({ error: "The account with full access cannot be changed here." }, 409);
  if (code === "P0002") return authResponse({ error: "This person has no administrator access any more. Please reload the page." }, 409);
  return authResponse({ error: "The change could not be saved. Please try again." }, 503);
}

/** Gives an administrator another role, or takes the access away. The database checks the permission again and keeps the record. */
export async function POST(request: Request) {
  const { refusal } = await reservedAccess("roles.manage");
  if (refusal) return refusal;
  const parsed = schema.safeParse(await readAuthBody(request));
  if (!parsed.success) return authResponse({ error: "Choose a person and a role." }, 422);
  const input = parsed.data;
  const session = await createClient() as unknown as SupabaseClient;

  if (input.action === "change") {
    const { error } = await session.rpc("csc_set_admin_role", { p_user_id: input.userId, p_role: input.role });
    return error ? refused(error.code) : authResponse({ ok: true });
  }

  const { data: roles, error } = await (createAdminClient() as unknown as SupabaseClient).from("admin_roles").select("role").eq("user_id", input.userId);
  if (error) return refused(undefined);
  if (!roles.length) return refused("P0002");
  if (roles.some(({ role }) => role === "super_admin")) return refused("23514");
  for (const { role } of roles) {
    const { error: failed } = await session.rpc("csc_revoke_admin_role", { p_user_id: input.userId, p_role: role });
    if (failed) return refused(failed.code);
  }
  return authResponse({ ok: true });
}
