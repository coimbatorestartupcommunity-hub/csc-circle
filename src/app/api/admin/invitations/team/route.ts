import { z } from "zod";
import { createInvitation, expireInvitations } from "@/lib/admin/invitations";
import { listAdministrators } from "@/lib/admin/administrators";
import { ASSIGNABLE_ROLES } from "@/lib/admin/permissions";
import { reservedAccess } from "@/lib/admin/reserved-access";
import { authResponse, isSafeOrigin, readAuthBody } from "@/lib/auth/http";
import { rateLimit } from "@/lib/rate-limit";
import { teamAddress } from "@/lib/team/addresses";
import { fromIstInput } from "@/lib/time";

const DAY = 86_400_000;
const schema = z.object({
  /** Indian time such as "2026-12-29T21:00". Null sends at once. */
  sendAt: z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/).nullable(),
  people: z.array(z.object({ email: z.string().trim().toLowerCase().max(254), role: z.enum(ASSIGNABLE_ROLES) })).min(1).max(50),
});
/** Resend takes only a few emails in a second. */
const pause = () => new Promise((resolve) => setTimeout(resolve, process.env.NODE_ENV === "test" ? 0 : 600));

/** Invites the whole core team with one click, now or at a chosen time. Only the Super Admin can do this. */
export async function POST(request: Request) {
  const { admin, refusal } = await reservedAccess("roles.manage");
  if (refusal) return refusal;
  if (!isSafeOrigin(request)) return authResponse({ error: "Request origin could not be verified." }, 403);
  if (!rateLimit(`admin-invitations:team:${admin.userId}`, 10, 60 * 60_000).allowed) return authResponse({ error: "Too many invitations in a short time. Please try again later." }, 429);
  const parsed = schema.safeParse(await readAuthBody(request));
  if (!parsed.success) return authResponse({ error: "Please check the people and the time." }, 422);
  const { sendAt: at, people } = parsed.data;
  if (new Set(people.map((person) => person.email)).size !== people.length || people.some((person) => !teamAddress(person.email))) return authResponse({ error: "Only addresses of the core team can be invited here." }, 422);
  const sendAt = at ? new Date(fromIstInput(at)) : null;
  if (sendAt && (Number.isNaN(sendAt.getTime()) || sendAt.getTime() < Date.now() + 60_000 || sendAt.getTime() > Date.now() + 14 * DAY)) return authResponse({ error: "Choose a time in the next 14 days, or leave it empty to send now." }, 422);

  try {
    await expireInvitations();
    const members = new Set((await listAdministrators()).map((one) => one.email.toLowerCase()));
    const failed: { email: string; error: string }[] = [];
    let sent = 0;
    for (const person of people.filter((one) => !members.has(one.email))) {
      if (sent || failed.length) await pause();
      const result = await createInvitation(admin, { email: person.email, role: person.role, fullName: teamAddress(person.email)!.name, message: "", sendAt });
      if (result.ok) sent += 1;
      else failed.push({ email: person.email, error: result.error });
    }
    if (!sent && failed.length) return authResponse({ error: failed[0].error, failed }, 503);
    return authResponse({ ok: true, sent, failed });
  } catch (error) {
    console.error("[invitations] team:", error instanceof Error ? error.message : "unknown error");
    return authResponse({ error: "The invitations could not be prepared. Please reload the page to see who was already invited." }, 503);
  }
}
