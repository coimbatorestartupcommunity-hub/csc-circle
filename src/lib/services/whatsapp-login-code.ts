import "server-only";
import { isWhatsAppUserId } from "@/lib/whatsapp/meta-webhook";
import { phoneCodeLimit, sendPhoneOtp } from "@/lib/auth/phone-auth";
import { isIndianMobile } from "@/lib/phone/key";
import { getWhatsAppLockConfig } from "@/lib/services/system-settings";
import { CSC_WHATSAPP_FOOTER } from "@/lib/services/community-pulse";

/**
 * WhatsApp-started login.
 *
 * A person who sends us "LOGIN" gets the same six digit code that the website normally sends. It goes out with the
 * approved login template, and their own message also opens a 24 hour window for plain replies.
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
  if (!isIndianMobile(cleanPhone)) {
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

  // The website and this command share one limit, so together they cannot be used to flood a number.
  const limit = await phoneCodeLimit(cleanPhone);
  if (limit === "too_many") {
    return reply([
      "⏳ *Too many login codes were requested*",
      "",
      "Please try again in an hour, or sign in with *Google* or your *email and password*: https://csc.logicintelligencetechnologies.in/login",
    ]);
  }
  if (limit === "wait") {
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
