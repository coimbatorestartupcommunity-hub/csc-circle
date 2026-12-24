import { z } from "zod";
import { revalidatePath, revalidateTag } from "next/cache";
import type { SupabaseClient } from "@supabase/supabase-js";
import { recordActivity, reservedAccess } from "@/lib/admin/reserved-access";
import { createAdminClient } from "@/lib/supabase/admin";
import { authResponse, isSafeOrigin, readAuthBody } from "@/lib/auth/http";
import { invalidatePublicContent } from "@/lib/redis/cache";
import type { PublicCacheFeature } from "@/lib/redis/config";

const schema = z.object({
  kind: z.enum([
    "event",
    "notice",
    "update",
    "collaboration",
    "opportunity",
    "resource",
  ]),
  id: z.uuid(),
});

export async function POST(request: Request) {
  if (!isSafeOrigin(request)) return authResponse({ error: "Permission denied." }, 403);
  const { admin: owner, refusal } = await reservedAccess("records.delete");
  if (refusal) return refusal;
  const parsed = schema.safeParse(await readAuthBody(request));
  if (!parsed.success) {
    return authResponse({ error: "This item could not be found. Please reload the page." }, 422);
  }

  const { kind, id } = parsed.data;
  const admin = createAdminClient() as unknown as SupabaseClient;
  const table = { event: "events", notice: "event_notices", update: "community_updates", collaboration: "collaborations", opportunity: "opportunities", resource: "resources" }[kind];
  const { data: item } = await admin.from(table).select("title").eq("id", id).maybeSingle();
  const pathsToRevalidate: string[] = ["/", "/admin"];
  const cacheTagsToRevalidate: string[] = [];
  const redisInvalidations: { feature: PublicCacheFeature; keys?: string[] }[] = [];

  try {
    if (kind === "event") {
      // Everything that belongs to the event goes in one step. An event with payments is refused and stays complete.
      const { data: eventSlug, error } = await admin.rpc("csc_delete_event", { target: id });
      if (error?.message.includes("event has payments")) {
        return authResponse({ error: "This event has ticket payments or expenses, so it can't be deleted. The financial report needs them. To take it off the website, choose Unpublish or Cancel Event instead." }, 409);
      }
      if (error?.message.includes("event not found")) return authResponse({ error: "This event no longer exists. Please reload the page." }, 404);
      if (error) throw new Error(`event: ${error.message}`);

      pathsToRevalidate.push("/events", "/admin/events");
      if (eventSlug) {
        pathsToRevalidate.push(`/events/${eventSlug}`);
        redisInvalidations.push({ feature: "events", keys: [eventSlug] });
      }
      cacheTagsToRevalidate.push("events");
      redisInvalidations.push({ feature: "events" });

    } else if (kind === "notice") {
      const { error } = await admin.from("event_notices").delete().eq("id", id);
      if (error) throw new Error(`notice: ${error.message}`);

      pathsToRevalidate.push("/events", "/admin/event-notices");
      cacheTagsToRevalidate.push("events", "notices");

    } else if (kind === "update") {
      const { data: existing } = await admin
        .from("community_updates")
        .select("slug")
        .eq("id", id)
        .maybeSingle();

      const { error } = await admin.from("community_updates").delete().eq("id", id);
      if (error) throw new Error(`update: ${error.message}`);

      pathsToRevalidate.push("/updates", "/admin/updates");
      if (existing?.slug) pathsToRevalidate.push(`/updates/${existing.slug}`);
      cacheTagsToRevalidate.push("updates");
      redisInvalidations.push({ feature: "updates", keys: existing?.slug ? [existing.slug] : undefined });

    } else if (kind === "collaboration") {
      const { data: existing } = await admin
        .from("collaborations")
        .select("slug")
        .eq("id", id)
        .maybeSingle();

      const { error } = await admin.from("collaborations").delete().eq("id", id);
      if (error) throw new Error(`collaboration: ${error.message}`);

      pathsToRevalidate.push("/collaborations", "/admin/collaborations");
      if (existing?.slug) pathsToRevalidate.push(`/collaborations/${existing.slug}`);
      cacheTagsToRevalidate.push("collaborations");
      redisInvalidations.push({ feature: "collaborations", keys: existing?.slug ? [existing.slug] : undefined });

    } else if (kind === "resource") {
      const { error } = await admin.from("resources").delete().eq("id", id);
      if (error) throw new Error(`resource: ${error.message}`);

      pathsToRevalidate.push("/resources", "/admin/resources");
      cacheTagsToRevalidate.push("resources");
      redisInvalidations.push({ feature: "resources" });

    } else if (kind === "opportunity") {
      const { error } = await admin.from("opportunities").delete().eq("id", id);
      if (error) throw new Error(`opportunity: ${error.message}`);

      pathsToRevalidate.push("/opportunities", "/admin/opportunities");
      cacheTagsToRevalidate.push("opportunities");
      redisInvalidations.push({ feature: "opportunities" });
    }

    await recordActivity(owner, `admin.${kind}.permanently_deleted`, { type: kind, id }, { title: (item as { title?: string } | null)?.title ?? null });

    // Invalidate next/cache and Redis public caches
    for (const tag of cacheTagsToRevalidate) {
      try {
        revalidateTag(tag, { expire: 0 });
      } catch {
        // Safe fallback
      }
    }
    for (const p of pathsToRevalidate) {
      try {
        revalidatePath(p);
      } catch {
        // Safe fallback
      }
    }
    for (const inv of redisInvalidations) {
      try {
        await invalidatePublicContent(inv.feature, inv.keys);
      } catch {
        // Non-fatal if Redis offline
      }
    }

    return authResponse({ ok: true, deleted: { kind, id } });
  } catch (error) {
    console.error("[delete-content] failed:", error instanceof Error ? error.message : "unknown error");
    return authResponse({ error: "This could not be deleted. Nothing was removed. Please try again." }, 500);
  }
}
