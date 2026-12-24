import { NextRequest, NextResponse } from "next/server";
import { CHECK_IN_OPENS_BEFORE_MS, hasOnlineSession, meetingUrlOf } from "@/lib/events/google-meet";
import { passKeyFromText } from "@/lib/events/pass-text";
import { clientIp, distributedRateLimit } from "@/lib/rate-limit";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

const PASS_FIELDS =
  "id,reference,pass_token,attendee_name,source_email,status,payment,event:events(id,title,slug,status,cancelled_at,format,starts_at,ends_at,admission,settings,maps_url)" as const;

const refuse = (status: string, error: string, code: number, details: Record<string, unknown> = {}) =>
  NextResponse.json({ ok: false, status, error, ...details }, { status: code, headers: { "Cache-Control": "no-store" } });

/** Checks an attendee in for an online session and answers with the private meeting link. */
export async function POST(request: NextRequest) {
  try {
    const body = (await request.json().catch(() => ({}))) as { token?: unknown };
    const key = passKeyFromText(body.token);
    if (!key) return refuse("invalid", "This is not a CSC event pass. Please use the QR code or the pass reference from your confirmation email.", 422);

    const admin = createAdminClient();
    // Generous enough for a venue where everyone shares one internet connection, but stops automated guessing.
    const limit = await distributedRateLimit(admin, "event-self-check-in", clientIp(request), 120, 60_000);
    if (!limit.allowed) return refuse("busy", "Too many attempts. Please wait a minute and try again.", 429);

    if (key.by === "source_email") {
      // An email address is no secret. Only its owner may use it instead of the QR code.
      const { data: { user } } = await (await createClient()).auth.getUser();
      const own = user?.email_confirmed_at ? user.email?.trim().toLowerCase() : undefined;
      if (own !== key.value) return refuse("sign_in", "To check in with your email address, please sign in with it first. You can also use the QR code or the pass reference from your confirmation email.", 401);
    }

    const { data: passes, error } = await admin.from("event_registrations").select(PASS_FIELDS).eq(key.by, key.value).order("created_at", { ascending: false }).limit(50);
    if (error) throw new Error(error.message);
    const now = Date.now();
    // One email address can hold passes for several events. The session that is on, or comes next, is the one that is meant.
    const pass = [...(passes ?? [])].sort((a, b) => sessionOrder(a, now) - sessionOrder(b, now))[0];
    const event = pass?.event;
    if (!pass || !event) return refuse("invalid", "We could not find this pass. Please use the QR code or the pass reference from your confirmation email.", 404);

    const about = { eventTitle: event.title, eventSlug: event.slug, startsAt: event.starts_at, endsAt: event.ends_at };
    if (event.cancelled_at || pass.status === "cancelled" || pass.status === "refunded") {
      return refuse("cancelled", event.cancelled_at ? "This event has been cancelled, so there is no session to join." : "This registration has been cancelled.", 410, about);
    }
    if (!["published", "archived"].includes(event.status)) return refuse("invalid", "This event is not open yet.", 409, about);
    if (!hasOnlineSession(event.format)) {
      return refuse("in_person_only", "This event takes place at the venue. Please show your QR pass at the entrance desk when you arrive.", 409, about);
    }
    if (Date.parse(event.ends_at) <= now) return refuse("concluded", "This session is over, so check-in is closed.", 410, about);
    const opensAt = Date.parse(event.starts_at) - CHECK_IN_OPENS_BEFORE_MS;
    if (now < opensAt) {
      return refuse("early", "Your pass is confirmed and valid. Check-in opens one hour before the session starts.", 425, { ...about, opensAt: new Date(opensAt).toISOString() });
    }

    const { data, error: checkInError } = await admin.rpc("csc_attendee_self_check_in", {
      p_pass_token: pass.pass_token ?? "",
      p_verified_email: pass.source_email,
      p_method: "attendee_self_qr_upload",
      p_ip: clientIp(request),
      p_user_agent: (request.headers.get("user-agent") ?? "").slice(0, 300),
    });
    if (checkInError) throw new Error(checkInError.message);
    const result = data as { ok?: boolean; status?: string; error?: string; already_checked_in?: boolean } | null;
    if (!result?.ok) return refuse(result?.status ?? "pending", result?.error ?? "This registration is not confirmed yet.", 409, about);

    return NextResponse.json(
      {
        ok: true,
        status: "checked_in",
        alreadyCheckedIn: result.already_checked_in === true,
        attendeeName: pass.attendee_name || "Attendee",
        reference: pass.reference,
        ...about,
        meetingUrl: meetingUrlOf(event),
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    console.error("[check-in] failed:", error instanceof Error ? error.message : error);
    return refuse("error", "The check-in could not be completed. Please try again in a moment.", 500);
  }
}

/** Running or coming sessions first, the nearest one on top. Finished ones and events without an online session come last. */
function sessionOrder(pass: { status: string; event: { format: string | null; starts_at: string; ends_at: string; cancelled_at: string | null } | null }, now: number): number {
  const event = pass.event;
  if (!event) return Number.MAX_SAFE_INTEGER;
  const open = Date.parse(event.ends_at) > now && !event.cancelled_at && hasOnlineSession(event.format) && ["confirmed", "checked_in"].includes(pass.status);
  return open ? Date.parse(event.starts_at) : Number.MAX_SAFE_INTEGER / 2 - Date.parse(event.ends_at);
}
