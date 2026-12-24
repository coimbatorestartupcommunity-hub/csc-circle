import { getMemberContext } from "@/lib/services/member/context";
import { authResponse, readAuthBody } from "@/lib/auth/http";
import { phoneCodeLimit, sendPhoneOtp } from "@/lib/auth/phone-auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { distributedRateLimit } from "@/lib/rate-limit";
import { isIndianMobile, phoneKey } from "@/lib/phone/key";
import { WHATSAPP_MAINTENANCE_LOCK } from "@/lib/whatsapp/maintenance-config";
import { WHATSAPP_SENDING_ENABLED } from "@/lib/whatsapp/sending";
import { getWhatsAppLockConfig } from "@/lib/services/system-settings";

export async function POST(request: Request) {
  try {
    if (!WHATSAPP_SENDING_ENABLED) {
      return authResponse({ error: "Mobile number verification is not available right now. Your account works without it." }, 503);
    }
    const lock = await getWhatsAppLockConfig();
    if (lock.locked && Date.now() < lock.unlockEpochMs) {
      return authResponse(
        {
          error: lock.reason || "WhatsApp verification is temporarily paused for scheduled maintenance.",
          locked: true,
          maintenanceNotice: WHATSAPP_MAINTENANCE_LOCK.getNotice(lock.reason, lock.tamilReason, lock.unlockEpochMs),
        },
        503,
      );
    }

    const ctx = await getMemberContext();
    if (ctx.mode !== "live" || !ctx.user) return authResponse({ error: "Please sign in to continue." }, 401);

    const body = await readAuthBody(request);
    const phone = phoneKey(typeof body?.phone === "string" ? body.phone : "");
    if (!isIndianMobile(phone)) return authResponse({ error: "Please enter a valid 10-digit mobile number." }, 422);

    const perMember = await distributedRateLimit(createAdminClient(), "phone-code-member", ctx.user.id, 8, 3_600_000);
    const limit = perMember.allowed ? await phoneCodeLimit(phone) : "too_many";
    if (limit === "wait") {
      return authResponse({ error: "A verification code was sent a moment ago. Please wait 30 seconds before asking for another one." }, 429);
    }
    if (limit === "too_many") return authResponse({ error: "Too many codes were requested. Please try again in an hour." }, 429);

    // WhatsApp only: a code read from an email inbox says nothing about who owns the phone number.
    const result = await sendPhoneOtp({ phone, channel: "whatsapp" });
    if (!result.success) return authResponse({ error: result.error || "The code could not be sent. Please try again." }, 502);
    if (result.whatsappDelivered === false) {
      return authResponse({ error: "We could not deliver the code on WhatsApp right now. Please try again in a moment." }, 502);
    }
    return authResponse({ ok: true, phone: result.phone });
  } catch (error) {
    console.error("[member/phone/send-otp]", error instanceof Error ? error.message : "unknown error");
    return authResponse({ error: "The code could not be sent right now. Please try again in a moment." }, 503);
  }
}
