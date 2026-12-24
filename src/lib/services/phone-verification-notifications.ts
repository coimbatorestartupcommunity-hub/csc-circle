import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { enqueueWhatsAppNotification, normalizePhoneForWhatsApp } from "@/lib/notifications/whatsapp-outbox";
import { sendCommunityEmail } from "@/lib/notifications/email";
import { renderMerakiEditorialEmail } from "@/lib/notifications/template-meraki";
import { dispatchTeamWhatsAppAlert } from "@/lib/services/team-alerts";

export interface PhoneVerificationNotificationInput {
  userId: string;
  phone: string;
  email?: string | null;
  name?: string | null;
  force?: boolean;
}

const BASE_URL = process.env.APP_BASE_URL || "https://csc.logicintelligencetechnologies.in";
const SUPPORT_EMAIL = process.env.CSC_SUPPORT_EMAIL || "coimbatorestartupcommunity@gmail.com";

/** The email a member gets after confirming a mobile number. "body" is plain text: the design makes it safe itself. */
export function phoneVerifiedMessage({ name, e164 }: { name: string; e164: string }) {
  return {
    subject: "Mobile Number Verified — Coimbatore Startup Community",
    html: renderMerakiEditorialEmail({
      base: BASE_URL,
      support: SUPPORT_EMAIL,
      badgeText: "MOBILE VERIFICATION CONFIRMED ✦",
      headline: "Mobile Number Verified",
      headlineItalic: "Successfully",
      greeting: `Vanakkam ${name},`,
      body: `Your mobile number +${e164} has been verified on Coimbatore Startup Community (CSC).\n\nYou can now sign in with a code sent to this number, and your event passes also arrive on WhatsApp.`,
      polaroidCaption: "CSC Verified Member Network",
      thumbtackNote: "If you did not confirm this number yourself, reply to this email so that we can secure your account.",
      gridNote: "Your mobile number is linked only to your own CSC Circle account.",
      checklistItems: [
        "Sign in with a one-time code sent to your mobile number",
        "Event passes with your entry QR code on WhatsApp",
        "Your membership ID card on your profile once your membership is approved",
      ],
      buttonText: "View Verified Profile & ID Card",
      buttonUrl: `${BASE_URL}/profile`,
    }),
    text: [
      `Hello ${name},`,
      "",
      `Your mobile number +${e164} has been verified on Coimbatore Startup Community (CSC).`,
      "",
      "You can now:",
      "1. Sign in with a one-time code sent to this number",
      "2. Receive your event passes with the entry QR code on WhatsApp",
      "3. Open your membership ID card on your profile once your membership is approved",
      "",
      `View Profile: ${BASE_URL}/profile`,
      "",
      "If you did not confirm this number yourself, reply to this email so that we can secure your account.",
      "",
      "CSC Circle Team",
    ].join("\n"),
  };
}

/**
 * Dispatches WhatsApp, Email, and In-App Inbox notifications when a member's mobile number is verified.
 */
export async function notifyPhoneVerifiedSuccess(input: PhoneVerificationNotificationInput) {
  const admin = createAdminClient();
  const { userId, phone, email, name } = input;
  const displayName = name?.trim() || "CSC Member";
  const { e164 } = normalizePhoneForWhatsApp(phone);

  const results = {
    whatsapp: false,
    email: false,
    inApp: false,
    errors: [] as string[],
  };

  // Exclude bot/system sender number and logicintelligencetechnologies@gmail.com per user directive
  if (
    email?.toLowerCase() === "logicintelligencetechnologies@gmail.com" ||
    e164.endsWith("5558231801")
  ) {
    return {
      whatsapp: false,
      email: false,
      inApp: false,
      errors: ["Skipped: system bot / excluded account"],
    };
  }

  const jobs: Promise<void>[] = [];

  // 1. WhatsApp Confirmation Message
  if (e164 && e164.length >= 10) {
    jobs.push(
      (async () => {
        try {
          const waText = [
            "✅ *Mobile number verified*",
            "",
            `Hello *${displayName}*, your number *+${e164}* is now linked to your CSC Circle account.`,
            "",
            "🔗 *Your profile and membership card:*",
            `${BASE_URL}/profile`,
          ].join("\n");

          const finalKey = input.force
            ? `phone-verify-success-${userId}-${Date.now()}`
            : `phone-verify-success-${userId}`;

          const waRes = await enqueueWhatsAppNotification({
            recipientPhone: e164,
            text: waText,
            messageType: "phone_verification_success",
            templateName: "phone_verification_success",
            templateVariables: [displayName, e164, `${BASE_URL}/profile`],
            name: displayName,
            idempotencyKey: finalKey,
          });

          results.whatsapp = waRes.success;
          if (!waRes.success && waRes.error) {
            results.errors.push(`WhatsApp error: ${waRes.error}`);
          }
        } catch (waErr) {
          const msg = waErr instanceof Error ? waErr.message : String(waErr);
          results.errors.push(`WhatsApp exception: ${msg}`);
        }
      })()
    );
  }

  // 2. Email Notification (Meraki Editorial Standard)
  if (email && email.includes("@")) {
    jobs.push(
      (async () => {
        try {
          const cleanNotificationId = `pv-${userId.replace(/[^a-zA-Z0-9-]/g, "").slice(0, 32)}`;
          await sendCommunityEmail({ to: email, ...phoneVerifiedMessage({ name: displayName, e164 }), notificationId: cleanNotificationId });

          results.email = true;
        } catch (emailErr) {
          const msg = emailErr instanceof Error ? emailErr.message : String(emailErr);
          results.errors.push(`Email error: ${msg}`);
        }
      })()
    );
  }

  // 3. In-App Inbox Notification
  jobs.push(
    (async () => {
      try {
        const dedupeKey = `phone-verify-success-${userId}`;
        const { error: inAppErr } = await admin.from("notifications").upsert(
          {
            channel: "in_app",
            type: "account",
            recipient_user_id: userId,
            title: "Mobile Number Verified",
            message: "Your mobile number is now linked to your account. You can sign in with a one-time code, and your event passes also arrive on WhatsApp.",
            action_url: "/profile",
            status: "available",
            delivered_at: new Date().toISOString(),
            dedupe_key: dedupeKey,
            audience: "member",
          },
          { onConflict: "dedupe_key" }
        );

        if (inAppErr) {
          results.errors.push(`In-App error: ${inAppErr.message}`);
        } else {
          results.inApp = true;
        }
      } catch (inAppEx) {
        const msg = inAppEx instanceof Error ? inAppEx.message : String(inAppEx);
        results.errors.push(`In-App exception: ${msg}`);
      }
    })()
  );

  // 4. Alert Core Leadership Team WhatsApp Group & Admin phone
  jobs.push(
    (async () => {
      try {
        await dispatchTeamWhatsAppAlert({
          type: "mobile_verified",
          title: "Member Mobile Number Verified",
          fields: {
            "Member": displayName,
            "Mobile Number": `+${e164}`,
            "Email": email || "N/A",
          },
          actionUrl: `${BASE_URL}/admin/members`,
        });
      } catch {}
    })()
  );

  // Await all notification channels in parallel
  await Promise.allSettled(jobs);

  return results;
}
