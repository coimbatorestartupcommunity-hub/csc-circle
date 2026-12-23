import { NextResponse } from "next/server";
import { rateLimit } from "@/lib/rate-limit";
import { sendPhoneOtp } from "@/lib/auth/phone-auth";
import { WHATSAPP_MAINTENANCE_LOCK } from "@/lib/whatsapp/maintenance-config";
import { WHATSAPP_SENDING_ENABLED } from "@/lib/whatsapp/sending";
import { getWhatsAppLockConfig } from "@/lib/services/system-settings";

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const phone = typeof body?.phone === "string" ? body.phone.trim() : "";
    const channel: "email" | "whatsapp" = body?.channel === "email" ? "email" : "whatsapp";

    if (channel === "whatsapp") {
      if (!WHATSAPP_SENDING_ENABLED) {
        return NextResponse.json(
          { error: "WhatsApp codes are not available right now. Please use email or Google to sign in." },
          { status: 503 }
        );
      }
      // Check dynamic WhatsApp lock from database/redis
      const waConfig = await getWhatsAppLockConfig();
      const isLocked = waConfig.locked && Date.now() < waConfig.unlockEpochMs;

      if (isLocked || WHATSAPP_MAINTENANCE_LOCK.isLocked()) {
        return NextResponse.json(
          {
            error: waConfig.reason || "WhatsApp OTP verification is temporarily paused for scheduled maintenance.",
            locked: true,
            maintenanceNotice: WHATSAPP_MAINTENANCE_LOCK.getNotice(waConfig.reason, waConfig.tamilReason),
          },
          { status: 503 }
        );
      }
    }

    if (!phone || phone.replace(/\D/g, "").length < 10) {
      return NextResponse.json(
        { error: "Please enter a valid 10-digit mobile phone number." },
        { status: 422 }
      );
    }

    const cleanNumber = phone.replace(/\D/g, "").slice(-10);

    // 30-Second Rate Limit Restriction per phone number requested by user
    const phoneLimit = rateLimit(`auth:phone:throttle:${cleanNumber}`, 1, 30_000);
    if (!phoneLimit.allowed) {
      return NextResponse.json(
        { error: "A verification code was recently sent. Please wait 30 seconds before requesting another OTP." },
        { status: 429 }
      );
    }

    const result = await sendPhoneOtp({ phone, channel });
    if (!result.success) {
      return NextResponse.json({ error: result.error || "Failed to dispatch code." }, { status: 400 });
    }

    // Be honest when WhatsApp could not deliver the code, so the person can choose email instead of waiting.
    if (channel === "whatsapp" && result.whatsappDelivered === false) {
      return NextResponse.json(
        { error: "We could not deliver the code on WhatsApp right now. Please try again in a moment or choose email instead." },
        { status: 502 },
      );
    }

    return NextResponse.json({
      ok: true,
      phone: result.phone,
      channel,
      message:
        channel === "email"
          ? "If this number is linked to an account, the code has been sent to that account's email."
          : "Verification code sent to WhatsApp.",
    });
  } catch {
    return NextResponse.json(
      { error: "Authentication service is temporarily unavailable." },
      { status: 503 }
    );
  }
}
