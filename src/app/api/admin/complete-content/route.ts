import { z } from "zod";
import { revalidatePath, revalidateTag } from "next/cache";
import { getAdminContext, can } from "@/lib/admin/gate";
import { createClient } from "@/lib/supabase/server";
import { authResponse, readAuthBody } from "@/lib/auth/http";
import { invalidatePublicContent } from "@/lib/redis/cache";
import type { PublicCacheFeature } from "@/lib/redis/config";

const schema = z.object({
  kind: z.enum(["event", "notice", "update", "collaboration", "opportunity", "resource"]),
  id: z.string().uuid(),
});

export async function POST(request: Request) {
  const context = await getAdminContext();
  const parsed = schema.safeParse(await readAuthBody(request));
  if (!parsed.success) return authResponse({ error: "Invalid completion request." }, 422);

  const isEventOrNotice = ["event", "notice"].includes(parsed.data.kind);
  if (
    context.mode !== "live" ||
    !can(context, isEventOrNotice ? "events.publish" : "content.manage")
  ) {
    return authResponse({ error: "Permission denied." }, 403);
  }

  const { kind, id } = parsed.data;
  const db = await createClient();

  const result = await db.rpc("csc_complete_content", { content_kind: kind, target: id });
  if (result.error) {
    if (/Permission denied/i.test(result.error.message)) return authResponse({ error: "Permission denied." }, 403);
    if (/not found/i.test(result.error.message)) return authResponse({ error: "Publish this item before marking it completed." }, 409);
    return authResponse({ error: "Could not mark content completed." }, 500);
  }

  for (const tag of ["events", "collaborations", "updates", "event-notices", "opportunities", "resources"]) {
    revalidateTag(tag, { expire: 0 });
  }
  revalidatePath("/", "layout");
  revalidatePath("/events");
  revalidatePath("/collaborations");
  revalidatePath("/updates");
  revalidatePath("/opportunities");
  revalidatePath("/resources");
  const featureForKind: Record<string, PublicCacheFeature> = {
    event: "events",
    notice: "events",
    update: "updates",
    collaboration: "collaborations",
    opportunity: "opportunities",
    resource: "resources",
  };
  const feature = featureForKind[kind];
  if (feature) await invalidatePublicContent(feature);
  return authResponse({ ok: true });
}
