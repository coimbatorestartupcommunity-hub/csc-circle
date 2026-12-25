import { after } from "next/server";
import { z } from "zod";
import { revalidatePath, revalidateTag } from "next/cache";
import type { SupabaseClient } from "@supabase/supabase-js";
import { getAdminContext, can } from "@/lib/admin/gate";
import { createAdminClient } from "@/lib/supabase/admin";
import { authResponse, isSafeOrigin, readAuthBody } from "@/lib/auth/http";
import { invalidatePublicContent } from "@/lib/redis/cache";
import { scheduleNotificationDelivery } from "@/lib/notifications/schedule";
import { closeOrdersOfEvent } from "@/lib/payments/cashfree-orders";

const schema = z.object({ confirmTitle: z.string().max(300) });

const REASONS: Array<[string, string, number]> = [
  ["not found", "Event not found.", 404],
  ["already cancelled", "This event is already cancelled.", 409],
  ["already over", "This event is already over, so it cannot be cancelled.", 409],
  ["not published", "Only a published or hidden event can be cancelled. Drafts can be deleted.", 409],
];

/**
 * Cancel an event for good. The event leaves the site, every active registration is cancelled, and each registrant is told
 * by email and WhatsApp. Money is not moved here: refunds are made in the Cashfree dashboard.
 */
export async function POST(request: Request, { params }: { params: Promise<{ eventId: string }> }) {
  const ctx = await getAdminContext();
  if (ctx.mode !== "live" || !ctx.userId || !can(ctx, "events.publish")) {
    return authResponse({ error: "Permission denied." }, 403);
  }
  if (!isSafeOrigin(request)) return authResponse({ error: "Request origin could not be verified." }, 403);

  const id = z.string().uuid().safeParse((await params).eventId);
  const body = schema.safeParse(await readAuthBody(request));
  if (!id.success || !body.success) return authResponse({ error: "Invalid request." }, 422);

  const admin = createAdminClient() as unknown as SupabaseClient;
  const { data: event, error: lookupError } = await admin.from("events").select("id,slug,title,status").eq("id", id.data).maybeSingle();
  if (lookupError) return authResponse({ error: "The event could not be read. Nothing was changed. Please try again." }, 503);
  if (!event) return authResponse({ error: "Event not found." }, 404);
  if (body.data.confirmTitle.trim() !== String(event.title).trim()) {
    return authResponse({ error: "The event name does not match. Nothing was changed." }, 422);
  }

  const { data: affected, error } = await admin.rpc("csc_cancel_event", { target: event.id });
  if (error) {
    const known = REASONS.find(([text]) => error.message.includes(text));
    return known
      ? authResponse({ error: known[1] }, known[2])
      : authResponse({ error: "The event could not be cancelled. Nothing was changed. Please try again." }, 500);
  }

  await admin.from("audit_logs").insert({
    action: "event.cancelled",
    actor_id: ctx.userId,
    actor_role: ctx.roles[0] ?? "admin",
    target_type: "events",
    target_id: event.id,
    before: { status: event.status },
    after: { status: "archived", cancelled: true, title: event.title, registrations: affected },
  });

  revalidateTag("events", { expire: 0 });
  revalidatePath("/", "layout");
  revalidatePath("/events");
  if (event.slug) revalidatePath(`/events/${event.slug}`);
  await invalidatePublicContent("events", event.slug ? [String(event.slug)] : undefined);
  // Nobody may pay for a cancelled event any more. A payment that is on its way is reported to the organisers for a refund.
  after(() => closeOrdersOfEvent(createAdminClient(), event.id).catch((err) => console.error("[events] open checkouts not closed:", err instanceof Error ? err.message : err)));
  scheduleNotificationDelivery();

  return authResponse({ ok: true, registrations: Number(affected ?? 0) });
}
