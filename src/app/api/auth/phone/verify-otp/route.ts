import { after } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { authResponse, readAuthBody } from "@/lib/auth/http";
import { distributedRateLimit } from "@/lib/rate-limit";
import { getWebsiteMaintenanceConfig } from "@/lib/services/system-settings";
import { notifyPhoneVerifiedSuccess } from "@/lib/services/phone-verification-notifications";
import { createPhoneAccount, createPhoneSessionToken, findPhoneSignIn, verifyPhoneOtpCode } from "@/lib/auth/phone-auth";
import { isIndianMobile, phoneKey } from "@/lib/phone/key";

async function isAdministrator(userId: string): Promise<boolean> {
  const { data } = await createAdminClient().from("admin_roles").select("role").eq("user_id", userId).limit(1);
  return Boolean(data?.length);
}

export async function POST(request: Request) {
  try {
    const body = await readAuthBody(request);
    const phone = phoneKey(typeof body?.phone === "string" ? body.phone : "");
    const code = typeof body?.code === "string" ? body.code.trim() : "";
    if (!isIndianMobile(phone) || !/^\d{6}$/.test(code)) {
      return authResponse({ error: "Please enter the 6-digit verification code." }, 422);
    }

    // Six digits can be guessed by trying many codes, so each number gets a few tries per code lifetime.
    const attempts = await distributedRateLimit(createAdminClient(), "phone-otp-verify", phone, 6, 600_000);
    if (!attempts.allowed) {
      return authResponse({ error: "Too many attempts. Please wait 10 minutes and request a new code." }, 429);
    }

    const match = await verifyPhoneOtpCode(phone, code);
    if (!match) return authResponse({ error: "This code is wrong or has expired. Please check it and try again." }, 401);

    const existing = await findPhoneSignIn(phone, match);
    if (!existing && match.accountId) {
      return authResponse({ error: "This code can no longer be used. Please request a new one." }, 401);
    }

    // During scheduled maintenance only administrators can sign in.
    const maintenance = await getWebsiteMaintenanceConfig();
    if (maintenance.enabled && !(existing && (await isAdministrator(existing.userId)))) {
      return authResponse({ error: "The website is under scheduled maintenance. Only administrators can sign in right now." }, 403);
    }

    const account = existing ?? (await createPhoneAccount(phone));
    const sb = await createClient();
    const { error: sessionError } = await sb.auth.verifyOtp({ token_hash: await createPhoneSessionToken(account.email), type: "magiclink" });
    if (sessionError) {
      console.error("[phone/verify-otp] session:", sessionError.code ?? "unknown");
      return authResponse({ error: "The sign-in could not be completed. Please request a new code and try again." }, 502);
    }

    // The number was confirmed just now only when the account is new. Later sign-ins need no message.
    if (!existing) {
      after(() => notifyPhoneVerifiedSuccess({ userId: account.userId, phone, email: null, name: null }).then(() => undefined));
    }

    return authResponse({
      ok: true,
      userId: account.userId,
      needsEmailPrompt: account.needsEmailPrompt,
      isNewUser: account.isNewUser,
      next: "/profile",
    });
  } catch (error) {
    console.error("[phone/verify-otp]", error instanceof Error ? error.message : "unknown error");
    return authResponse({ error: "The sign-in service is temporarily unavailable. Please try again in a moment." }, 503);
  }
}
