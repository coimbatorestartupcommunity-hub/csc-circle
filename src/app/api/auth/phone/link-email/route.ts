import { after } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { authResponse, readAuthBody } from "@/lib/auth/http";
import { distributedRateLimit } from "@/lib/rate-limit";
import { emailChangeKey, redeemOneTimeCode } from "@/lib/auth/one-time-codes";
import { createPhoneSessionToken, linkConfirmedEmail } from "@/lib/auth/phone-auth";
import { sendEmailChangedNotice } from "@/lib/auth/security-code";
import { notifyPhoneVerifiedSuccess } from "@/lib/services/phone-verification-notifications";
import { linkEmailAddressSchema } from "@/lib/validations/auth";

/**
 * Step 2 of adding or changing the email address. The code proves that the member can read mail at the new address.
 * A member who signed in with a phone number and already has an account under that address is taken to it.
 */
export async function POST(request: Request) {
  try {
    const sb = await createClient();
    const { data: { user }, error: userError } = await sb.auth.getUser();
    if (userError || !user) return authResponse({ error: "Please sign in again to continue." }, 401);

    const body = await readAuthBody(request);
    const parsed = linkEmailAddressSchema.safeParse(body?.email);
    const code = typeof body?.code === "string" ? body.code.trim() : "";
    if (!parsed.success) return authResponse({ error: "Please enter a valid email address." }, 422);
    if (!/^\d{6}$/.test(code)) return authResponse({ error: "Please enter the 6-digit code from the email." }, 422);
    const email = parsed.data;

    const admin = createAdminClient();
    const attempts = await distributedRateLimit(admin, "email-code-verify", user.id, 6, 600_000);
    if (!attempts.allowed) return authResponse({ error: "Too many attempts. Please wait 10 minutes and request a new code." }, 429);

    if (!(await redeemOneTimeCode({ kind: "auth_security_code", key: emailChangeKey(user.id, email), code }))) {
      return authResponse({ error: "This code is wrong or has expired. Please check it and try again." }, 401);
    }

    const result = await linkConfirmedEmail({ id: user.id, email: user.email ?? null }, email);
    if (!result.ok) return authResponse({ error: result.error }, result.status);

    const { data: profile } = await admin.from("profiles").select("full_name, whatsapp").eq("id", result.userId).maybeSingle();
    if (result.previousEmail) {
      const previousEmail = result.previousEmail;
      after(() =>
        sendEmailChangedNotice({ previousEmail, newEmail: email, name: profile?.full_name }).then(
          () => undefined,
          (error) => console.error("[link-email] notice:", error instanceof Error ? error.message : "unknown error"),
        ),
      );
    }
    if (result.joined && profile?.whatsapp) {
      const phone = profile.whatsapp;
      after(() => notifyPhoneVerifiedSuccess({ userId: result.userId, phone, email, name: profile.full_name, force: true }).then(() => undefined));
    }

    // The browser still holds a session for the old address (or for the account that was joined), so it gets a new one.
    let signedIn = false;
    try {
      const { error } = await sb.auth.verifyOtp({ token_hash: await createPhoneSessionToken(email), type: "magiclink" });
      signedIn = !error;
    } catch (error) {
      console.error("[link-email] session:", error instanceof Error ? error.message : "unknown error");
    }
    return authResponse({ ok: true, email, joined: result.joined, signedIn, next: signedIn ? "/profile" : "/login" });
  } catch (error) {
    console.error("[link-email]", error instanceof Error ? error.message : "unknown error");
    return authResponse({ error: "Your email address could not be saved right now. Please try again in a moment." }, 503);
  }
}
