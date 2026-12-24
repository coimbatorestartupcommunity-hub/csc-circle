import { after } from "next/server";
import { getMemberContext } from "@/lib/services/member/context";
import { authResponse, readAuthBody } from "@/lib/auth/http";
import { confirmPhone, isPhoneOnlyEmail, verifyPhoneOtpCode } from "@/lib/auth/phone-auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { distributedRateLimit } from "@/lib/rate-limit";
import { isIndianMobile, phoneKey } from "@/lib/phone/key";
import { notifyPhoneVerifiedSuccess } from "@/lib/services/phone-verification-notifications";

export async function POST(request: Request) {
  try {
    const ctx = await getMemberContext();
    if (ctx.mode !== "live" || !ctx.user) return authResponse({ error: "Please sign in to continue." }, 401);
    const user = ctx.user;

    const body = await readAuthBody(request);
    const phone = phoneKey(typeof body?.phone === "string" ? body.phone : "");
    const code = typeof body?.code === "string" ? body.code.trim() : "";
    if (!isIndianMobile(phone) || !/^\d{6}$/.test(code)) return authResponse({ error: "Please enter the 6-digit verification code." }, 422);

    const admin = createAdminClient();
    const perMember = await distributedRateLimit(admin, "phone-verify-member", user.id, 6, 600_000);
    const perNumber = perMember.allowed && (await distributedRateLimit(admin, "phone-otp-verify", phone, 6, 600_000)).allowed;
    if (!perNumber) return authResponse({ error: "Too many attempts. Please wait 10 minutes and request a new code." }, 429);

    // A code that was sent by email proves an inbox, not this phone number, so only WhatsApp codes count here.
    const match = await verifyPhoneOtpCode(phone, code);
    if (!match || match.accountId) return authResponse({ error: "This code is wrong or has expired. Please check it and try again." }, 401);

    const saved = await confirmPhone(user.id, phone);
    const { data: profile } = await admin.from("profiles").select("full_name, email").eq("id", user.id).maybeSingle();
    after(() =>
      notifyPhoneVerifiedSuccess({
        userId: user.id,
        phone: saved,
        email: isPhoneOnlyEmail(profile?.email) ? null : profile?.email ?? user.email,
        name: profile?.full_name ?? null,
        force: true,
      }).then(() => undefined),
    );
    return authResponse({ ok: true, phone: saved });
  } catch (error) {
    console.error("[member/phone/verify-otp]", error instanceof Error ? error.message : "unknown error");
    return authResponse({ error: "Your number could not be saved right now. Please request a new code and try again." }, 503);
  }
}
