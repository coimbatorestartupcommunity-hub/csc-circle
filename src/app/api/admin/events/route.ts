import { scheduleNotificationDelivery } from "@/lib/notifications/schedule";
import { revalidatePath, revalidateTag } from "next/cache";
import { z } from "zod";
import { getAdminContext } from "@/lib/admin/gate";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { authResponse, readAuthBody } from "@/lib/auth/http";
import { eventEditorSchema } from "@/lib/validations/admin";
import { invalidatePublicContent } from "@/lib/redis/cache";
import { planOrganizers, saveOrganizers } from "@/lib/finance/event-organizers";

/** What the database says when it refuses an event, and what the administrator is told. */
const REFUSALS: readonly [string, string][] = [
  ["invalid event times", "The event must end after it starts."],
  ["invalid capacity", "Enter a capacity of at least 1, or leave it empty."],
  ["capacity below confirmed count", "More seats are already confirmed than this capacity allows."],
  ["cannot change confirmed ticket pricing", "The price cannot be changed any more, because tickets have already been confirmed."],
  ["event is cancelled", "This event was cancelled, so it cannot be published again."],
  ["forbidden", "Permission denied."],
];

export async function POST(request: Request) {
  try {
    const ctx = await getAdminContext();
    if (ctx.mode !== "live" || !ctx.userId) return authResponse({ error: "Administrator access required." }, 403);
    const parsed = z.object({ event: eventEditorSchema, id: z.string().uuid().optional() }).safeParse(await readAuthBody(request));
    if (!parsed.success) return authResponse({ error: parsed.error.issues[0]?.message ?? "Check the event details." }, 422);
    const { id } = parsed.data;
    // The organizers are kept with the event's finance records, not in its settings.
    const { organizerIds, ...event } = parsed.data.event;
    // The editor picks a date only. Registration stays open for that whole day, India time.
    if (event.registrationDeadline && /^\d{4}-\d{2}-\d{2}$/.test(event.registrationDeadline)) {
      event.registrationDeadline = `${event.registrationDeadline}T23:59:59+05:30`;
    }
    if (!ctx.permissions.has(id ? "events.update" : "events.create") || (event.status === "published" && !ctx.permissions.has("events.publish"))) return authResponse({ error: "Permission denied." }, 403);
    const sb = await createClient();
    if (event.coverImage?.startsWith("event-covers/")) {
      if (!/^event-covers\/[0-9a-f-]{36}\.webp$/i.test(event.coverImage)) return authResponse({ error: "Invalid event cover reference." }, 422);
      const { error: imageError } = await createAdminClient().storage.from("member-portraits").download(event.coverImage);
      if (imageError) return authResponse({ error: "The uploaded event cover could not be verified. Upload it again." }, 422);
    }
    const organizers = organizerIds ? await planOrganizers(id ?? null, organizerIds) : null;
    if (organizers?.error != null) return authResponse({ error: organizers.error }, organizers.status);
    if (organizers) event.organizer = organizers.plan.names;
    const previous = id ? await sb.from("events").select("cover_image,slug").eq("id", id).maybeSingle() : null;
    const { data, error } = await sb.rpc("csc_save_event", { payload: event, target: id ?? undefined });
    if (error) {
      const known = error.code === "23505" ? "Another event already uses this web address name. Please choose a different one." : REFUSALS.find(([text]) => error.message.includes(text))?.[1];
      if (!known) console.error("[admin/events] event not saved:", error.message);
      return authResponse({ error: known ?? "The event was not saved. Please check the date, times, price and capacity." }, 409);
    }
    // Everything the form contains is stored by now. The organizers have a table of their own.
    const targetId = (data as string) || id;
    if (targetId && organizers && !(await saveOrganizers({ id: targetId, title: event.title }, { ...ctx, userId: ctx.userId }, organizers.plan))) {
      return authResponse({ error: "The event was saved, but its organizers were not. Open the event and save it again.", id: targetId }, 503);
    }
    const oldCover = previous?.data?.cover_image;
    if (oldCover && oldCover !== event.coverImage && /^event-covers\/[0-9a-f-]{36}\.webp$/i.test(oldCover)) {
      await createAdminClient().storage.from("member-portraits").remove([oldCover]);
    }
    revalidateTag("events", { expire: 0 });
    revalidatePath("/events");
    revalidatePath(`/events/${event.slug}`);
    if (previous?.data?.slug && previous.data.slug !== event.slug) {
      revalidatePath(`/events/${previous.data.slug}`);
    }
    revalidatePath("/");
    await invalidatePublicContent("events", previous?.data?.slug && previous.data.slug !== event.slug ? [event.slug, previous.data.slug] : [event.slug]);
    scheduleNotificationDelivery();
    return authResponse({ ok: true, id: data });
  } catch { return authResponse({ error: "Event saving is unavailable." }, 503); }
}
