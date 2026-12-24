import { createAdminClient } from "@/lib/supabase/admin";
import { authResponse, readAuthBody } from "@/lib/auth/http";
import { clientIp, distributedRateLimit } from "@/lib/rate-limit";
import { phoneCodeLimit, sendPhoneOtp } from "@/lib/auth/phone-auth";
import { isIndianMobile, phoneKey } from "@/lib/phone/key";
import { WHATSAPP_MAINTENANCE_LOCK } from "@/lib/whatsapp/maintenance-config";
import { WHATSAPP_SENDING_ENABLED } from "@/lib/whatsapp/sending";
import { getWhatsAppLockConfig } from "@/lib/services/system-settings";

export async function POST(request: Request) {
  try {
    const body = await readAuthBody(request);
    if (!body) return authResponse({ error: "This request could not be read. Please reload the page and try again." }, 400);
    const phone = phoneKey(typeof body.phone === "string" ? body.phone : "");
    const channel: "email" | "whatsapp" = body.channel === "email" ? "email" : "whatsapp";

    if (channel === "whatsapp") {
      if (!WHATSAPP_SENDING_ENABLED) {
        return authResponse({ error: "WhatsApp codes are not available right now. Please use email or Google to sign in." }, 503);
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
    }

    if (!isIndianMobile(phone)) return authResponse({ error: "Please enter a valid 10-digit mobile number." }, 422);

    // Many people can share one network at an event, so this only stops automated requests.
    const network = await distributedRateLimit(createAdminClient(), "phone-code-network", clientIp(request), 60, 600_000);
    if (!network.allowed) return authResponse({ error: "Too many codes were requested from this network. Please try again in a few minutes." }, 429);

    const limit = await phoneCodeLimit(phone);
    if (limit === "wait") {
      return authResponse({ error: "A verification code was sent a moment ago. Please wait 30 seconds before asking for another one." }, 429);
    }
    if (limit === "too_many") {
      return authResponse({ error: "Too many codes were requested for this number. Please try again in an hour, or sign in with Google or your email and password." }, 429);
    }

    const result = await sendPhoneOtp({ phone, channel });
    if (!result.success) return authResponse({ error: result.error || "The code could not be sent. Please try again." }, 502);

    // Be honest when WhatsApp could not deliver the code, so the person can choose email instead of waiting.
    if (channel === "whatsapp" && result.whatsappDelivered === false) {
      return authResponse({ error: "We could not deliver the code on WhatsApp right now. Please try again in a moment or choose email instead." }, 502);
    }

    return authResponse({
      ok: true,
      phone: result.phone,
      channel,
      message:
        channel === "email"
          ? "If this number is linked to an account, the code has been sent to that account's email."
          : "Verification code sent to WhatsApp.",
    });
  } catch (error) {
    console.error("[phone/send-otp]", error instanceof Error ? error.message : "unknown error");
    return authResponse({ error: "The sign-in service is temporarily unavailable. Please try again in a moment." }, 503);
  }
}
