import "server-only";

import { can, getAdminContext } from "@/lib/admin/gate";
import { TEAM_MEETING_ACCESS, type Permission } from "@/lib/admin/permissions";
import type { SignedInAdmin } from "@/lib/admin/reserved-access";
import { authResponse, isSafeOrigin } from "@/lib/auth/http";
import { rateLimit } from "@/lib/rate-limit";

/** For changes that the whole team makes together. Returns the administrator, or the answer to send back. */
export async function teamAccessTo(area: string, request: Request, needed: readonly Permission[] = TEAM_MEETING_ACCESS): Promise<{ admin: SignedInAdmin; refusal: null } | { admin: null; refusal: Response }> {
  const context = await getAdminContext();
  if (context.mode !== "live" || !context.userId || !needed.some((permission) => can(context, permission))) return { admin: null, refusal: authResponse({ error: "You do not have the permission for this." }, 403) };
  if (!isSafeOrigin(request)) return { admin: null, refusal: authResponse({ error: "Request origin could not be verified." }, 403) };
  if (!rateLimit(`${area}:${context.userId}`, 300, 60 * 60_000).allowed) return { admin: null, refusal: authResponse({ error: "Too many changes in a short time. Please try again later." }, 429) };
  return { admin: context as SignedInAdmin, refusal: null };
}
