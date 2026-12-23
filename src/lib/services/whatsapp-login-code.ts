import "server-only";
import { isWhatsAppUserId } from "@/lib/whatsapp/meta-webhook";
import { rateLimit } from "@/lib/rate-limit";
import { sendPhoneOtp } from "@/lib/auth/phone-auth";
import { getWhatsAppLockConfig } from "@/lib/services/system-settings";
import { CSC_WHATSAPP_FOOTER } from "@/lib/services/community-pulse";

/**
 * WhatsApp-started login.
 *
 * Meta only lets a business start a conversation with an approved template, and our account cannot create the
 * Authentication template yet. A person who messages us first opens a 24 hour window, inside which a normal text
 * message is always delivered. So the login page offers "send LOGIN to our WhatsApp number", and this module answers
 * that message with the same six digit code the website normally sends.
 *
 * The code is created for the number that sent the message, which WhatsApp itself has already proven is theirs.
 */

/** Messages that ask for a login code. Matched against the whole message, ignoring case and surrounding spaces. */
export const LOGIN_COMMAND = /^(login|log in|sign in|signin|login code|login otp|otp)$/i;

export interface LoginRequestOutcome {
  /** What the person should be told (also used by tests). */
  replyText: string;
  /** False when the code message itself is the reply, so nothing more should be sent. */
  sendReply: boolean;
}

function reply(lines: string[]): LoginRequestOutcome {
  return { replyText: [...lines, "", CSC_WHATSAPP_FOOTER].join("\n"), sendReply: true };
}

export async function handleWhatsAppLoginRequest(cleanPhone: string): Promise<LoginRequestOutcome> {
  if (isWhatsAppUserId(cleanPhone)) {
    return reply([
      "📱 *WhatsApp hides your phone number, so we cannot send a code here*",
      "",
      "Please sign in with *email* or *Google*: https://csc.logicintelligencetechnologies.in/login",
    ]);
  }
  const last10 = cleanPhone.slice(-10);

  // Codes are looked up by the last ten digits, so a foreign number with the same ending must never get one.
  if (!/^91\d{10}$/.test(cleanPhone)) {
    return reply([
      "📱 *Login codes work with Indian (+91) numbers only*",
      "",
      "Please sign in with *email* or *Google*: https://csc.logicintelligencetechnologies.in/login",
    ]);
  }

  // Respect the same maintenance pause the website OTP form obeys.
  const lock = await getWhatsAppLockConfig();
  if (lock.locked && Date.now() < lock.unlockEpochMs) {
    return reply([
      "🛠️ *Login codes are paused for a short maintenance*",
      "",
      lock.reason || "WhatsApp verification is temporarily paused. Please try again shortly, or sign in with email on the login page.",
    ]);
  }

  // Same 30 second limit as the website, so this cannot be used to flood a number.
  const limit = rateLimit(`auth:phone:throttle:${last10}`, 1, 30_000);
  if (!limit.allowed) {
    return reply([
      "⏳ *A code was just sent to you*",
      "",
      "Please wait about 30 seconds before asking for another code. The most recent code is the one that works.",
    ]);
  }

  // The person has just messaged us, so this plain text reaches them even without an approved template.
  const result = await sendPhoneOtp({ phone: cleanPhone, channel: "whatsapp" });
  if (!result.success || result.whatsappDelivered === false) {
    return reply([
      "⚠️ *We could not send your login code right now*",
      "",
      "Please send *LOGIN* again in a minute, or choose *email* on the login page to receive the code by email.",
    ]);
  }

  // sendPhoneOtp already sent the code message, which is the reply. Nothing more to send.
  return {
    replyText: "Your login code has been sent. Enter it on the login page with this mobile number.",
    sendReply: false,
  };
}
