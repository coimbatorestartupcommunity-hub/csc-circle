import { NextResponse } from "next/server";
import { createClient, getAuthUser } from "@/lib/supabase/server";
import { safeNext } from "@/lib/auth/redirects";
import { scheduleNotificationDelivery } from "@/lib/notifications/schedule";
import { getWebsiteMaintenanceConfig } from "@/lib/services/system-settings";

/** Re-check the authoritative identity and account state after either sign-in method. */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const user = await getAuthUser();
  if (!user?.email_confirmed_at) return NextResponse.redirect(new URL("/login", url.origin));
  const sb = await createClient();
  const { error: bootstrapError } = await sb.rpc("csc_ensure_profile");
  if (bootstrapError) return NextResponse.redirect(new URL("/access-denied", url.origin));
  // Resolve administrative identity server-side, but retain the requested
  // profile landing by default for every account.
  const { data: adminRoles } = await sb
    .from("admin_roles")
    .select("role")
    .eq("user_id", user.id)
    .limit(1);

  const isAdmin = Boolean(adminRoles && adminRoles.length > 0);

  // During scheduled maintenance mode, ONLY verified administrators can sign in.
  // Non-admin sessions are immediately terminated and routed to /maintenance.
  const maintenance = await getWebsiteMaintenanceConfig();
  if (maintenance.enabled && !isAdmin) {
    await sb.auth.signOut();
    return NextResponse.redirect(new URL("/maintenance?error=admin_only", url.origin));
  }

  const rawNext = url.searchParams.get("next");
  if (isAdmin) {
    // Back to the page that was asked for, for example an event pass or a registration that was started.
    const adminTarget = rawNext ? safeNext(rawNext) : maintenance.enabled ? "/admin" : "/profile/account";
    // First verified login queues a welcome in an auth.users trigger. Drain
    // it after successful auth completion instead of waiting for daily cron.
    scheduleNotificationDelivery();
    return NextResponse.redirect(new URL(`/auth/success?next=${encodeURIComponent(adminTarget)}`, url.origin));
  }
  const [{ data: membership, error: membershipError }, { data: profile, error: profileError }] = await Promise.all([
    sb.from("memberships").select("status").eq("user_id", user.id).maybeSingle(),
    sb.from("profiles").select("id").eq("id", user.id).maybeSingle(),
  ]);
  if (membershipError || profileError) return NextResponse.redirect(new URL("/access-denied", url.origin));
  // A declined application does not lock anybody out: the person can still open event passes and apply again.
  if (membership && ["suspended", "revoked"].includes(membership.status))
    return NextResponse.redirect(new URL("/access-denied", url.origin));
  // Whoever asked for a page gets it: an event to register for, or the pass from the confirmation email. Without one,
  // a new account starts with the membership claim.
  const next = rawNext && rawNext !== "/profile/account" ? safeNext(rawNext, "/profile/claim") : "/profile/claim";
  // Incomplete profiles are completed on the profile page itself; avoid
  // splitting first-time members into an unrelated empty onboarding screen.
  if (!profile) return NextResponse.redirect(new URL("/access-denied", url.origin));
  // Drain queued first-login welcome emails for ordinary member accounts too.
  scheduleNotificationDelivery();
  return NextResponse.redirect(new URL(`/auth/success?next=${encodeURIComponent(next)}`, url.origin));
}
