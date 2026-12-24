import { NextResponse } from "next/server";
import { z } from "zod";
import { recordActivity, reservedAccess } from "@/lib/admin/reserved-access";
import { groupLink, saveTeamGroupLink } from "@/lib/admin/team-group";
import { authResponse, isSafeOrigin, readAuthBody } from "@/lib/auth/http";

const bodySchema = z.object({ link: z.string().trim().max(300) });

/** Saves the link of the team's WhatsApp group. An empty link removes it. */
export async function PUT(request: Request) {
  const { admin, refusal } = await reservedAccess("settings.manage");
  if (refusal) return refusal;
  if (!isSafeOrigin(request)) return authResponse({ error: "Request origin could not be verified." }, 403);
  const parsed = bodySchema.safeParse(await readAuthBody(request));
  const link = parsed.success && parsed.data.link ? groupLink(parsed.data.link) : null;
  if (!parsed.success || (parsed.data.link && !link)) {
    return authResponse({ error: "Please paste the invite link of a WhatsApp group. It starts with https://chat.whatsapp.com/." }, 422);
  }
  if (!(await saveTeamGroupLink(link, admin.userId))) return authResponse({ error: "The link could not be saved. Please try again." }, 503);
  // The link itself stays out of the activity log.
  await recordActivity(admin, link ? "team.group_link.saved" : "team.group_link.removed", { type: "setting", id: "team_whatsapp_group" });
  return NextResponse.json({ ok: true, link });
}
