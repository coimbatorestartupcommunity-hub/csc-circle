import { NextResponse } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { isSafeOrigin } from "@/lib/auth/http";
import { createAdminClient } from "@/lib/supabase/admin";
import { clientIp, distributedRateLimit } from "@/lib/rate-limit";

const schema = z.object({
  fullName: z.string().trim().min(2, "Please enter your full name.").max(100),
  email: z.string().trim().toLowerCase().email("Please enter a valid email address.").max(254),
  whatsapp: z.string().trim().regex(/^\+?[0-9][0-9\s()-]{7,18}$/, "Please enter a valid WhatsApp number."),
  organization: z.string().trim().max(120).optional(),
  notes: z.string().trim().max(500).optional(),
});

const noStore = { "Cache-Control": "no-store" };

/**
 * Join the waitlist for an event whose registration has closed. No payment is taken.
 * Only works when the event has "Allow waitlist" switched on and registration is closed.
 */
export async function POST(request: Request, { params }: { params: Promise<{ eventId: string }> }) {
  if (!isSafeOrigin(request)) return NextResponse.json({ ok: false, error: "Invalid request origin." }, { status: 403, headers: noStore });
  const { eventId } = await params;
  if (!z.string().uuid().safeParse(eventId).success) return NextResponse.json({ ok: false, error: "Event not found." }, { status: 404, headers: noStore });

  const body = schema.safeParse(await request.json().catch(() => null));
  if (!body.success) {
    return NextResponse.json({ ok: false, error: body.error.issues[0]?.message ?? "Check your details and try again." }, { status: 422, headers: noStore });
  }

  const admin = createAdminClient();
  const limited = await distributedRateLimit(admin, "event-waitlist-ip", clientIp(request), 5, 600_000);
  if (!limited.allowed) {
    return NextResponse.json({ ok: false, error: "Too many requests from this device. Please try again in a few minutes." }, { status: 429, headers: noStore });
  }

  const { data: event } = await admin
    .from("events")
    .select("id,status,registration_state,registration_deadline,starts_at,settings")
    .eq("id", eventId)
    .maybeSingle();
  if (!event || event.status !== "published") return NextResponse.json({ ok: false, error: "Event not found." }, { status: 404, headers: noStore });

  const settings = (event.settings as Record<string, unknown> | null) ?? {};
  const now = Date.now();
  const registrationClosed =
    event.registration_state === "closed" ||
    (event.registration_state === "open" && Boolean(event.registration_deadline) && Date.parse(String(event.registration_deadline)) <= now);
  if (settings.allowWaitlist !== true || !registrationClosed || Date.parse(event.starts_at) <= now) {
    return NextResponse.json({ ok: false, error: "The waitlist is not open for this event." }, { status: 409, headers: noStore });
  }

  const { fullName, email, whatsapp, organization, notes } = body.data;

  // Someone who already holds a pass does not need the waitlist.
  const [{ data: pass }, { data: paid }] = await Promise.all([
    admin.from("event_registrations").select("id").eq("event_id", eventId).eq("source_email", email).in("status", ["confirmed", "checked_in"]).limit(1).maybeSingle(),
    admin.from("paid_event_registrations").select("id").eq("event_id", eventId).eq("email", email).eq("status", "confirmed").limit(1).maybeSingle(),
  ]);
  if (pass || paid) {
    return NextResponse.json({ ok: false, error: "You are already registered for this event. Check your email for your entry pass." }, { status: 409, headers: noStore });
  }

  // event_waitlist is newer than the generated database types, so use an untyped client for it.
  const waitlist = admin as unknown as SupabaseClient;
  const { data: existing } = await waitlist
    .from("event_waitlist")
    .select("id,status")
    .eq("event_id", eventId)
    .eq("email", email)
    .maybeSingle();
  if (existing && existing.status !== "cancelled") {
    return NextResponse.json({ ok: true, alreadyListed: true }, { headers: noStore });
  }

  const row = {
    event_id: eventId,
    full_name: fullName,
    email,
    whatsapp,
    organization: organization || null,
    notes: notes || null,
    status: "waiting",
    invite_token_hash: null,
    invited_at: null,
    invite_expires_at: null,
    updated_at: new Date().toISOString(),
  };
  const { error } = existing
    ? await waitlist.from("event_waitlist").update(row).eq("id", existing.id)
    : await waitlist.from("event_waitlist").insert(row);
  if (error) return NextResponse.json({ ok: false, error: "We could not add you to the waitlist. Please try again." }, { status: 500, headers: noStore });

  return NextResponse.json({ ok: true }, { headers: noStore });
}
