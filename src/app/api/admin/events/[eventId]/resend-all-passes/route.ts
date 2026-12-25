import { z } from "zod";
import { can, getAdminContext } from "@/lib/admin/gate";
import { recordActivity } from "@/lib/admin/reserved-access";
import { authResponse, isSafeOrigin } from "@/lib/auth/http";
import { scheduleNotificationDelivery } from "@/lib/notifications/schedule";
import { clientIp, distributedRateLimit } from "@/lib/rate-limit";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * Sends the confirmation with the QR code again to everybody who has a confirmed pass for the event. Every pass goes to its
 * own address: on a group booking that is the address of each person, not of the one who paid. The database looks up the
 * address of the booking when a pass has none.
 */
export async function POST(request: Request, { params }: { params: Promise<{ eventId: string }> }) {
  const ctx = await getAdminContext();
  if (ctx.mode !== "live" || !ctx.userId || !can(ctx, "registrations.approve")) return authResponse({ error: "Permission denied." }, 403);
  if (!isSafeOrigin(request)) return authResponse({ error: "Request origin could not be verified." }, 403);
  const eventId = z.uuid().safeParse((await params).eventId);
  if (!eventId.success) return authResponse({ error: "Event not found." }, 404);
  const admin = createAdminClient();
  const limit = await distributedRateLimit(admin, "admin-resend-all", `${ctx.userId}:${clientIp(request)}`, 3, 600_000);
  if (!limit.allowed) return authResponse({ error: "The passes were just sent. Please wait ten minutes before you send them again." }, 429);

  const { data: passes, error } = await admin
    .from("event_registrations")
    .select("id,reference")
    .eq("event_id", eventId.data)
    .eq("status", "confirmed")
    .not("pass_token", "is", null)
    .limit(1000);
  if (error) return authResponse({ error: "The registrations could not be read. Please try again." }, 503);
  if (!passes.length) return authResponse({ error: "Nobody has a confirmed pass for this event." }, 409);

  let queued = 0;
  for (const pass of passes) {
    const { data, error: queueError } = await admin.rpc("csc_resend_event_pass", { p_registration_id: pass.id });
    if (queueError) console.error("[resend-all] pass not queued:", pass.reference, queueError.message);
    if (data) queued++;
  }
  if (!queued) return authResponse({ error: "No pass was sent. The event may be over, cancelled or not published." }, 409);
  await recordActivity({ ...ctx, userId: ctx.userId }, "event.passes_resent", { type: "events", id: eventId.data }, { passes: queued });
  scheduleNotificationDelivery();
  return authResponse({
    ok: true,
    message: queued === passes.length
      ? `${queued} ${queued === 1 ? "pass is" : "passes are"} being sent by email.`
      : `${queued} of ${passes.length} passes are being sent by email. Please send the others from the list below.`,
  });
}
