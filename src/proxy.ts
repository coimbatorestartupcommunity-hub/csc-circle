import { NextResponse, type NextRequest } from "next/server";
import { createServerClient } from "@supabase/ssr";
import { safeNext } from "@/lib/auth/redirects";
import { getMaintenanceState, isOpenDuringMaintenance } from "@/lib/maintenance/gate";

const SEARCH_CRAWLER = /Googlebot|bingbot|Applebot/i;

/** What a visitor gets while the website is closed for maintenance. */
function maintenanceResponse(request: NextRequest, endsAt: number | null): NextResponse {
  const headers = {
    "Cache-Control": "private, no-store",
    "Retry-After": String(endsAt ? Math.max(60, Math.ceil((endsAt - Date.now()) / 1000)) : 3600),
  };
  if (request.nextUrl.pathname.startsWith("/api/")) {
    return NextResponse.json({ error: "The website is under scheduled maintenance. Please try again later.", maintenance: true }, { status: 503, headers });
  }
  // Search engines keep a page listed when it answers 503, but may drop one that redirects to a hidden page.
  if (SEARCH_CRAWLER.test(request.headers.get("user-agent") || "")) {
    return new NextResponse("Scheduled maintenance", { status: 503, headers });
  }
  return NextResponse.redirect(new URL("/maintenance", request.url), { status: 307, headers });
}

/**
 * Proxy (Next 16's renamed middleware). Refreshes the Supabase auth session
 * cookie and gates application page requests on a verified Supabase identity.
 *
 * This is NOT an authorization boundary — real access checks live in the member
 * layout and in the data services (server-side, ownership-enforced via RLS).
 */
export async function proxy(request: NextRequest) {
  let response = NextResponse.next({ request });
  const pathname = request.nextUrl.pathname;
  const isApi = pathname.startsWith("/api/");

  const maintenance = isOpenDuringMaintenance(pathname) ? null : await getMaintenanceState();
  const closed = maintenance?.active === true;
  // API routes check access themselves; the proxy only closes them during maintenance.
  if (isApi && !closed) return response;
  const userAgent = request.headers.get("user-agent") || "";
  const isSocialCrawler = /facebookexternalhit|WhatsApp|Twitterbot|LinkedInBot|TelegramBot|Slackbot|Discordbot|Googlebot|bingbot|Applebot/i.test(userAgent);

  const isAuthPublic = [
    "/login", "/signup", "/forgot-password", "/reset-password",
    "/privacy", "/terms", "/security", "/help", "/contact", "/community-guidelines", "/membership",
    "/maintenance",
    "/updates",
    "/events",
    // Published collaborations are public, like events. WhatsApp and email link here for people without an account.
    "/collaborations",
    // Payment review pages opened from a WhatsApp or email link; the unguessable order reference is the access key.
    "/pay",
    "/members",
    "/survey/member-onboarding",
    "/auth/callback", "/auth/confirm", "/auth/signout",
    // Invitees do not have an admin role yet. This page must load so its
    // client can exchange the email URL fragment for a short-lived HttpOnly
    // cookie before the invitee signs in and accepts the invitation.
    "/admin/accept-invitation",
    // QR Pass check-in & Meet access portals must be accessible for attendees
    // checking in via QR pass, OTP, or pass token
    "/events/google-meet/check-in",
    "/events/check-in",
    "/events/meet-access",
    "/agreements/sign",
    "/agreements/verify",
  ].some((path) => pathname === path || pathname.startsWith(`${path}/`))
    || pathname === "/"
    || /^\/events\/[^/]+$/.test(pathname)
    || isSocialCrawler;

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) {
    if (closed) return maintenanceResponse(request, maintenance.endsAt);
    if (isAuthPublic || pathname.startsWith("/api/")) return response;
    return new NextResponse("Authentication is not configured. Please contact CSC support.", {
      status: 503,
      headers: { "Cache-Control": "private, no-store" },
    });
  }

  // A request with no Supabase session cookie cannot have a session to verify
  // or refresh. Avoid initializing Auth for unauthenticated requests; getClaims
  // reads the current time internally and is meaningful only for a real cookie
  // session. Layouts and data services still verify authenticated requests.
  const hasSessionCookie = request.cookies.getAll().some(({ name }) =>
    /^sb-.+-auth-token(?:\.\d+)?$/.test(name),
  );
  if (!hasSessionCookie) {
    // An administrator who opens /admin while signed out goes to the sign-in page as usual.
    if (closed && !(pathname === "/admin" || pathname.startsWith("/admin/"))) return maintenanceResponse(request, maintenance.endsAt);
    response.headers.set("Cache-Control", "private, no-store");
    if (!isAuthPublic && !pathname.startsWith("/api/")) {
      const login = new URL("/login", request.url);
      login.searchParams.set("next", `${pathname}${request.nextUrl.search}`);
      const redirect = NextResponse.redirect(login);
      redirect.headers.set("Cache-Control", "private, no-store");
      return redirect;
    }
    return response;
  }

  const supabase = createServerClient(url, key, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        cookiesToSet.forEach(({ name, value }) =>
          request.cookies.set(name, value),
        );
        response = NextResponse.next({ request });
        cookiesToSet.forEach(({ name, value, options }) =>
          response.cookies.set(name, value, options),
        );
      },
    },
  });

  // getClaims verifies the identity and refreshes near-expiry sessions while
  // writing rotated cookies through setAll. Avoid a separate getSession call:
  // it loads the same cookie session a second time and its user object is not
  // an authorization source. Sensitive account/role changes are checked with
  // getUser in layouts and service functions.
  try {
    const verified = await supabase.auth.getClaims();
    const verificationError = verified.error;
    const authenticated = Boolean(verified.data?.claims?.sub);
    const authenticationServiceUnavailable = verificationError &&
      (!verificationError.status || verificationError.status >= 500 || verificationError.status === 429);
    if (closed) {
      const userId = verified.data?.claims?.sub;
      // Row level security lets people read only their own admin role.
      const { data: roles } = userId
        ? await supabase.from("admin_roles").select("role").eq("user_id", userId).limit(1)
        : { data: null };
      if (!roles?.length) {
        const blocked = maintenanceResponse(request, maintenance.endsAt);
        response.cookies.getAll().forEach((cookie) => blocked.cookies.set(cookie));
        return blocked;
      }
    }
    if (authenticationServiceUnavailable && !isAuthPublic) {
      return new NextResponse("Authentication is temporarily unavailable. Please retry.", {
        status: 503,
        headers: { "Cache-Control": "private, no-store", "Retry-After": "5" },
      });
    }
    if (!authenticated && !isAuthPublic && !pathname.startsWith("/api/")) {
      const login = new URL("/login", request.url);
      login.searchParams.set("next", `${pathname}${request.nextUrl.search}`);
      const redirect = NextResponse.redirect(login);
      redirect.headers.set("Cache-Control", "private, no-store");
      return redirect;
    }
    if (authenticated && pathname === "/login") {
      const target = "/auth/complete";
      const destination = new URL(target, request.url);
      if (pathname === "/login") destination.searchParams.set("next", safeNext(request.nextUrl.searchParams.get("next")));
      const redirect = NextResponse.redirect(destination);
      response.cookies.getAll().forEach((cookie) => redirect.cookies.set(cookie));
      redirect.headers.set("Cache-Control", "private, no-store");
      return redirect;
    }
  } catch {
    if (closed) return maintenanceResponse(request, maintenance.endsAt);
    if (!isAuthPublic && !pathname.startsWith("/api/")) {
      return new NextResponse("Authentication is temporarily unavailable. Please retry.", {
        status: 503,
        headers: { "Cache-Control": "private, no-store", "Retry-After": "5" },
      });
    }
  }
  response.headers.set("Cache-Control", "private, no-store");

  return response;
}

export const config = {
  // Exclude framework internals and static assets. APIs are included only so that maintenance mode can close them;
  // they return their own 401/403 responses rather than a browser login redirect.
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\..*).*)"],
};
