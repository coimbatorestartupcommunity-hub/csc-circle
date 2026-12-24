import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { authResponse, readAuthBody } from "@/lib/auth/http";
import { hasRecovery, clearRecovery } from "@/lib/auth/recovery";
import { loginSchema, signupSchema, forgotPasswordSchema, resetPasswordSchema, changePasswordSchema } from "@/lib/validations/auth";
import { rateLimit, clientIp, distributedRateLimit } from "@/lib/rate-limit";
import { isPhoneOnlyEmail } from "@/lib/auth/phone-auth";
import { phoneKey } from "@/lib/phone/key";
import { z } from "zod";
import { safeNext } from "@/lib/auth/redirects";
import {
  generateSecurityCode,
  sendSecurityCodeEmail,
  verifySecurityCode,
  sendPasswordRecoveryEmail,
  sendSignupConfirmationEmail,
} from "@/lib/auth/security-code";

type AuthFailure = { code?: string; message: string; status?: number };

function isAlreadyRegistered(error: AuthFailure): boolean {
  return error.code === "user_already_exists" || error.code === "email_exists" || /already\s+(?:been\s+)?(?:registered|exists)|email\s+(?:address\s+)?already/i.test(error.message);
}

/** The account service accepted the request but could not send its email. Only then do we send the same link ourselves. */
function couldNotSendMail(error: AuthFailure): boolean {
  return ["over_email_send_rate_limit", "email_address_not_authorized", "unexpected_failure"].includes(error.code ?? "") || /sending .*(e?mail)/i.test(error.message);
}

/** Our own confirmation page checks the token. The link never signs anybody in without it. */
function confirmLink(origin: string, tokenHash: string, type: "signup" | "recovery" | "email", next?: string): string {
  const url = new URL("/auth/confirm", origin);
  url.searchParams.set("token_hash", tokenHash);
  url.searchParams.set("type", type);
  if (next) url.searchParams.set("next", next);
  return url.toString();
}

export async function POST(request: Request, context: { params: Promise<{ action: string }> }) {
  const { action } = await context.params;
  if (!["login", "signup", "recover", "reset", "reauthenticate", "change-password", "resend"].includes(action)) return authResponse({ error: "Not found." }, 404);
  const ip = clientIp(request);
  if (ip && ip !== "unknown") {
    const limit = rateLimit(`auth:${action}:${ip}`, 120, 120_000);
    if (!limit.allowed) return authResponse({ error: "Too many attempts from this network. Please wait a few minutes before trying again." }, 429);
  }
  try {
    const body = await readAuthBody(request);
    if (!body) return authResponse({ error: "Invalid request." }, 400);

    // Email-level throttle to prevent targeted password spraying
    if (body.email && typeof body.email === "string") {
      const emailThrottle = rateLimit(`auth:${action}:email:${body.email.toLowerCase().trim()}`, 5, 300_000);
      if (!emailThrottle.allowed) {
        return authResponse({ error: "Too many attempts for this email. Please wait a few minutes." }, 429);
      }
    }
    const sb = await createClient();
    const origin = new URL(request.url).origin;
    const captchaToken = typeof body.captchaToken === "string" ? body.captchaToken : undefined;
    if (process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY && !captchaToken && ["login", "signup", "recover"].includes(action))
      return authResponse({ error: "Complete the verification challenge." }, 422);
    if (action === "login") {
      const parsed = loginSchema.safeParse(body);
      if (!parsed.success) return authResponse({ error: "Check your email and password." }, 422);
      const { error } = await sb.auth.signInWithPassword({ ...parsed.data, options: { captchaToken } });
      if (error) return authResponse({ error: "Sign-in failed. Check your credentials and verify your email." }, 401);
      return authResponse({ ok: true });
    }
    if (action === "signup") {
      const parsed = signupSchema.safeParse(body);
      if (!parsed.success) return authResponse({ error: "Check your details, mobile number, and password requirements." }, 422);
      const v = parsed.data;
      const phone = phoneKey(v.phone);
      const next = safeNext(typeof body.next === "string" ? body.next : null);
      const details = { full_name: v.fullName, name: v.fullName, phone, whatsapp: phone, accepted_terms: true };

      const { data, error } = await sb.auth.signUp({
        email: v.email,
        password: v.password,
        options: { captchaToken, emailRedirectTo: `${origin}/auth/confirm?next=${encodeURIComponent(next)}`, data: details },
      });
      // An existing member gets no new account. The service answers with an empty identity list instead of an error.
      const taken = error ? isAlreadyRegistered(error) : Boolean(data.user && data.user.identities?.length === 0);
      if (taken) return authResponse({ error: "An account with this email already exists. Please sign in instead." }, 409);

      let userId = data?.user?.id;
      if (error) {
        const failed = "Your account could not be created right now. Please try again in a few minutes.";
        if (!couldNotSendMail(error)) return authResponse({ error: error.code === "weak_password" ? "Please choose a stronger password." : failed }, 400);
        // The account stays closed until the person opens the link in this email.
        const { data: link, error: linkError } = await createAdminClient().auth.admin.generateLink({
          type: "signup", email: v.email, password: v.password, options: { data: details },
        });
        if (linkError && isAlreadyRegistered(linkError)) return authResponse({ error: "An account with this email already exists. Please sign in instead." }, 409);
        const token = link?.properties?.hashed_token;
        if (linkError || !token) return authResponse({ error: failed }, 400);
        await sendSignupConfirmationEmail({ email: v.email, confirmUrl: confirmLink(origin, token, "signup", next), name: v.fullName });
        userId = link.user?.id;
      }

      // Keep the number on the profile as "not confirmed yet". A profile that already has a number keeps it.
      if (userId) {
        const { error: profileError } = await createAdminClient().from("profiles").update({ whatsapp: phone }).eq("id", userId).is("whatsapp", null);
        if (profileError) console.error("[signup] number could not be saved:", profileError.code ?? "unknown");
      }
      return authResponse({ ok: true });
    }
    if (action === "recover" || action === "resend") {
      const parsed = forgotPasswordSchema.safeParse(body);
      if (!parsed.success) return authResponse({ error: "Enter a valid email address." }, 422);
      const email = parsed.data.email.toLowerCase();

      const { error } = action === "recover"
        ? await sb.auth.resetPasswordForEmail(email, { redirectTo: `${origin}/auth/confirm`, captchaToken })
        : await sb.auth.resend({ type: "signup", email, options: { emailRedirectTo: `${origin}/auth/confirm`, captchaToken } });

      if (error && couldNotSendMail(error)) {
        try {
          const admin = createAdminClient();
          // Only for accounts that exist, and a confirmation link only while the address is unconfirmed.
          const { data: accountId } = await admin.rpc("csc_account_id_by_email", { p_email: email });
          const { data: account } = accountId ? await admin.auth.admin.getUserById(accountId) : { data: null };
          const wanted = account?.user && !isPhoneOnlyEmail(email) && (action === "recover" || !account.user.email_confirmed_at);
          if (wanted) {
            const { data: link } = await admin.auth.admin.generateLink({ type: action === "recover" ? "recovery" : "magiclink", email });
            const token = link?.properties?.hashed_token;
            const name = (account.user?.user_metadata?.full_name as string) || null;
            if (token && action === "recover") await sendPasswordRecoveryEmail({ email, actionLink: confirmLink(origin, token, "recovery"), name });
            else if (token) await sendSignupConfirmationEmail({ email, confirmUrl: confirmLink(origin, token, "email"), name });
          }
        } catch (mailError) {
          console.error(`[${action}] email could not be sent:`, mailError instanceof Error ? mailError.message : "unknown error");
        }
      }
      // The same answer for every address, so nobody can find out who has an account.
      return authResponse({ ok: true });
    }

    const { data: { user }, error: userError } = await sb.auth.getUser();
    if (userError || !user) return authResponse({ error: "Sign in again to continue." }, 401);

    if (action === "reauthenticate") {
      if (!user.email || isPhoneOnlyEmail(user.email)) return authResponse({ error: "Please add your email address first. The security code is sent to it." }, 409);
      const admin = createAdminClient();
      if (!(await distributedRateLimit(admin, "password-code-gap", user.id, 1, 30_000)).allowed) {
        return authResponse({ error: "A code was sent a moment ago. Please wait 30 seconds before asking for another one." }, 429);
      }
      if (!(await distributedRateLimit(admin, "password-code-hour", user.id, 6, 3_600_000)).allowed) {
        return authResponse({ error: "Too many codes were requested. Please try again in an hour." }, 429);
      }
      try {
        const code = await generateSecurityCode(user.id);
        const name = (user.user_metadata?.full_name as string) || (user.user_metadata?.name as string) || null;
        await sendSecurityCodeEmail({ email: user.email, code, name, purpose: "password_change" });
      } catch (mailError) {
        console.error("[reauthenticate] security code:", mailError instanceof Error ? mailError.message : "unknown error");
        return authResponse({ error: "We could not send the security code. Please try again in a moment." }, 502);
      }
      return authResponse({ ok: true });
    }

    if (action === "reset") {
      const parsed = resetPasswordSchema.safeParse(body);
      if (!parsed.success) return authResponse({ error: "Check the password requirements and confirmation." }, 422);
      if (!await hasRecovery(user.id)) return authResponse({ error: "Recovery link is invalid or expired. Request a new link." }, 403);
      const { error } = await sb.auth.updateUser({ password: parsed.data.password });
      if (error) return authResponse({ error: "Could not update your password. Request a new recovery link." }, 400);
      await clearRecovery();
      const { error: signoutError } = await sb.auth.signOut({ scope: "global" });
      return authResponse({ ok: true, sessionsRevoked: !signoutError });
    }

    const parsed = changePasswordSchema.safeParse(body);
    const nonce = z.string().regex(/^\d{6}$/).safeParse(body.nonce);
    if (!parsed.success || !nonce.success) return authResponse({ error: "Check the password, confirmation, and emailed security code." }, 422);

    const admin = createAdminClient();
    if (!(await distributedRateLimit(admin, "password-code-verify", user.id, 6, 600_000)).allowed) {
      return authResponse({ error: "Too many attempts. Please wait 10 minutes and request a new code." }, 429);
    }
    if (!(await verifySecurityCode(user.id, nonce.data))) {
      return authResponse({ error: "The security code is wrong or has expired. Please check it or request a new one." }, 401);
    }
    const { error: passwordError } = await admin.auth.admin.updateUserById(user.id, { password: parsed.data.newPassword });
    if (passwordError) {
      return authResponse({ error: passwordError.code === "weak_password" ? "Please choose a stronger password." : "Your password could not be saved. Please request a new code and try again." }, 400);
    }

    const { error: signoutError } = await sb.auth.signOut({ scope: "global" });
    return authResponse({ ok: true, sessionsRevoked: !signoutError });
  } catch {
    return authResponse({ error: "Authentication is temporarily unavailable. Please try again later." }, 503);
  }
}
