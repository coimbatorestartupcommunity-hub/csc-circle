import { z } from "zod";
import { revalidatePath, revalidateTag } from "next/cache";
import type { SupabaseClient } from "@supabase/supabase-js";
import { getAdminContext, can } from "@/lib/admin/gate";
import { createAdminClient } from "@/lib/supabase/admin";
import { authResponse, isSafeOrigin, readAuthBody } from "@/lib/auth/http";
import { invalidatePublicContent } from "@/lib/redis/cache";

const schema = z.object({ visible: z.boolean() });

/**
 * Hide an event from the public site, or show it again.
 *
 * Hiding moves a published event to "archived". The public pages, the events list and checkout all
 * read only published events, so a hidden event disappears everywhere and cannot be paid for.
 * Existing registrations, passes and payments are left untouched, and showing the event again
 * restores it exactly as it was.
 */
export async function POST(request: Request, { params }: { params: Promise<{ eventId: string }> }) {
  const ctx = await getAdminContext();
  if (ctx.mode !== "live" || !ctx.userId || !can(ctx, "events.publish")) {
    return authResponse({ error: "Permission denied." }, 403);
  }
  if (!isSafeOrigin(request)) return authResponse({ error: "Request origin could not be verified." }, 403);

  const { eventId } = await params;
  const id = z.string().uuid().safeParse(eventId);
  const body = schema.safeParse(await readAuthBody(request));
  if (!id.success || !body.success) return authResponse({ error: "Invalid request." }, 422);

  const admin = createAdminClient() as unknown as SupabaseClient;
  const { data: event, error: lookupError } = await admin
    .from("events")
    .select("id,slug,title,status,cancelled_at")
    .eq("id", id.data)
    .maybeSingle();
  if (lookupError || !event) return authResponse({ error: "Event not found." }, 404);

  if (event.cancelled_at) return authResponse({ error: "This event is cancelled, so it cannot be shown again." }, 409);

  const from = body.data.visible ? "archived" : "published";
  const to = body.data.visible ? "published" : "archived";
  if (event.status === to) return authResponse({ ok: true, status: to, unchanged: true });
  if (event.status !== from) {
    return authResponse(
      { error: body.data.visible ? "Only a hidden event can be shown again." : "Only a published event can be hidden. Drafts are already private." },
      409,
    );
  }

  const { error } = await admin.from("events").update({ status: to }).eq("id", event.id).eq("status", from);
  if (error) return authResponse({ error: "Could not change the event visibility." }, 500);

  await admin.from("audit_logs").insert({
    action: body.data.visible ? "event.shown" : "event.hidden",
    actor_id: ctx.userId,
    actor_role: ctx.roles[0] ?? "admin",
    target_type: "events",
    target_id: event.id,
    before: { status: from },
    after: { status: to, title: event.title },
  });

  revalidateTag("events", { expire: 0 });
  revalidatePath("/", "layout");
  revalidatePath("/events");
  if (event.slug) revalidatePath(`/events/${event.slug}`);
  await invalidatePublicContent("events", event.slug ? [String(event.slug)] : undefined);

  return authResponse({ ok: true, status: to });
}
