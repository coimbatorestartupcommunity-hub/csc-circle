import { z } from "zod";
import { revalidatePath, revalidateTag } from "next/cache";
import type { SupabaseClient } from "@supabase/supabase-js";
import { getAdminContext, can } from "@/lib/admin/gate";
import { createAdminClient } from "@/lib/supabase/admin";
import { authResponse, isSafeOrigin, readAuthBody } from "@/lib/auth/http";
import { invalidatePublicContent } from "@/lib/redis/cache";

const schema = z.object({ open: z.boolean() });

/**
 * Close registration for an event, or open it again.
 *
 * Closing sets registration_state to "closed". The event stays on the public site and is not marked
 * completed, but the registration form is replaced by a "Registration closed" notice and every
 * registration and checkout route refuses new bookings. Existing registrations, passes and payments
 * are not touched. Completed events cannot be closed or reopened here.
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
    .select("id,slug,title,status,registration_state,registration_deadline")
    .eq("id", id.data)
    .maybeSingle();
  if (lookupError || !event) return authResponse({ error: "Event not found." }, 404);
  if (event.registration_state === "completed") {
    return authResponse({ error: "This event is already completed." }, 409);
  }

  const from = String(event.registration_state ?? "");
  const to = body.data.open ? "open" : "closed";
  if (from === to) return authResponse({ ok: true, registrationState: to, unchanged: true });

  const update: Record<string, unknown> = { registration_state: to };
  // Reopening after the deadline has passed would close again straight away, so clear the old deadline.
  if (body.data.open && event.registration_deadline && Date.parse(String(event.registration_deadline)) <= Date.now()) {
    update.registration_deadline = null;
  }

  const { error } = await admin.from("events").update(update).eq("id", event.id);
  if (error) return authResponse({ error: "Could not change registration for this event." }, 500);

  await admin.from("audit_logs").insert({
    action: body.data.open ? "event.registration_opened" : "event.registration_closed",
    actor_id: ctx.userId,
    actor_role: ctx.roles[0] ?? "admin",
    target_type: "events",
    target_id: event.id,
    before: { registration_state: from },
    after: { ...update, title: event.title },
  });

  revalidateTag("events", { expire: 0 });
  revalidatePath("/", "layout");
  revalidatePath("/events");
  if (event.slug) revalidatePath(`/events/${event.slug}`);
  await invalidatePublicContent("events", event.slug ? [String(event.slug)] : undefined);

  return authResponse({ ok: true, registrationState: to });
}
