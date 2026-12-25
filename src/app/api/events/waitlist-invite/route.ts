import { NextResponse } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createAdminClient } from "@/lib/supabase/admin";
import { clientIp, distributedRateLimit } from "@/lib/rate-limit";
import { findValidWaitlistInvite } from "@/lib/events/waitlist";

const noStore = { "Cache-Control": "private, no-store" };

/** Checks a waitlist payment link and returns the details to pre-fill the checkout form. */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const token = url.searchParams.get("token");
  const eventId = url.searchParams.get("event");
  const admin = createAdminClient();
  const limited = await distributedRateLimit(admin, "waitlist-invite-check", clientIp(request), 20, 600_000);
  if (!limited.allowed) return NextResponse.json({ ok: false, error: "Too many requests." }, { status: 429, headers: noStore });

  const entry = await findValidWaitlistInvite(admin as unknown as SupabaseClient, token).catch(() => "unreadable" as const);
  if (entry === "unreadable") return NextResponse.json({ ok: false, error: "The link could not be checked just now. Please reload the page." }, { status: 503, headers: noStore });
  if (!entry || (eventId && entry.event_id !== eventId)) {
    return NextResponse.json({ ok: false, error: "This payment link is invalid or has expired." }, { status: 404, headers: noStore });
  }
  return NextResponse.json(
    {
      ok: true,
      invite: {
        eventId: entry.event_id,
        fullName: entry.full_name,
        email: entry.email,
        whatsapp: entry.whatsapp,
        organization: entry.organization ?? "",
        expiresAt: entry.invite_expires_at,
      },
    },
    { headers: noStore },
  );
}
