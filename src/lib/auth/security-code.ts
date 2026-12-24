import "server-only";
import { randomUUID } from "node:crypto";
import { createOneTimeCode, redeemOneTimeCode } from "@/lib/auth/one-time-codes";
import { sendCommunityEmail } from "@/lib/notifications/email";
import { emailConfiguration } from "@/lib/notifications/config";
import { renderMerakiEditorialEmail } from "@/lib/notifications/template-meraki";

/** Creates a 6-digit code that lets this member change the password. Valid for 10 minutes, works once. */
export function generateSecurityCode(userId: string): Promise<string> {
  return createOneTimeCode({ kind: "auth_security_code", key: `password:${userId}` });
}

export async function verifySecurityCode(userId: string, inputCode: string): Promise<boolean> {
  return (await redeemOneTimeCode({ kind: "auth_security_code", key: `password:${userId}`, code: inputCode })) !== null;
}

function codeBox(code: string, note: string): string {
  return `
    <div style="background-color: #FAF8F5; border-radius: 16px; border: 2px dashed #94A3B8; padding: 22px 16px; text-align: center; margin: 20px 0; box-sizing: border-box;">
      <span style="font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace; font-size: 36px; font-weight: 900; letter-spacing: 10px; color: #0F172A; display: block;">
        ${code}
      </span>
      <span style="display: block; font-size: 11px; color: #64748B; margin-top: 8px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.05em;">
        Valid for 10 minutes · Single-use authorization code
      </span>
    </div>
    <p style="font-size: 12px; line-height: 1.6; color: #64748B; margin: 0 0 16px 0; text-align: center;">
      ${note}
    </p>
  `;
}

/** The code that proves an address belongs to the person who is adding it. The person may be a stranger, so no name is used. */
export function emailConfirmationCodeMessage(code: string) {
  const config = emailConfiguration();
  const warning =
    "Never share this code. Whoever has it can use this email address with their own CSC Circle account. If you did not ask for it, you can ignore this email and nothing will change.";
  return {
    subject: `Confirm Your Email Address: ${code} — CSC Circle`,
    html: renderMerakiEditorialEmail({
      base: config.base,
      support: config.support,
      badgeText: "CSC ACCOUNT SECURITY",
      headline: "Confirm Your Email Address",
      headlineItalic: "Email Verification Code",
      greeting: "Hello,",
      body: "Use the 6-digit code below to confirm this email address for your Coimbatore Startup Community (CSC Circle) account:",
      customMarkup: codeBox(code, warning),
      buttonText: "Open CSC Circle",
      buttonUrl: `${config.base}/profile/settings`,
      thumbtackNote: "Valid for 10 minutes. Enter it only on the CSC Circle page where you asked for it.",
    }),
    text: [
      "CSC Circle — Email Verification Code",
      "",
      "Hello,",
      "",
      `Your 6-digit code to confirm this email address is: ${code}`,
      "",
      "It is valid for 10 minutes and works once.",
      warning,
      "",
      "— Coimbatore Startup Community",
    ].join("\n"),
  };
}

/** Tells the previous address that the account now uses another one, so a change nobody asked for is noticed at once. */
export function emailChangedMessage({ newEmail, name }: { newEmail: string; name?: string | null }) {
  const config = emailConfiguration();
  const recipientName = name?.trim() || "CSC Circle Member";
  const [local, domain] = newEmail.split("@");
  const masked = `${local.slice(0, 2)}${"•".repeat(4)}@${domain}`;
  const changedAt = new Intl.DateTimeFormat("en-IN", { dateStyle: "long", timeStyle: "short", timeZone: "Asia/Kolkata" }).format(new Date());
  return {
    subject: "Your CSC Circle Email Address Was Changed — CSC Circle",
    html: renderMerakiEditorialEmail({
      base: config.base,
      support: config.support,
      badgeText: "CSC ACCOUNT SECURITY",
      headline: "Your Email Address Was Changed",
      headlineItalic: "Account Security Notice",
      greeting: `Hello ${recipientName},`,
      body: `The sign-in email address of your Coimbatore Startup Community (CSC Circle) account was changed to ${masked} on ${changedAt} (IST). If you made this change, you do not need to do anything.`,
      customMarkup: `<p style="font-size: 13px; line-height: 1.6; color: #0F172A; margin: 0 0 16px 0;"><strong>If you did not make this change</strong>, write to <a href="mailto:${config.support}">${config.support}</a> immediately so that we can secure your account.</p>`,
      buttonText: "Open CSC Circle",
      buttonUrl: `${config.base}/login`,
      thumbtackNote: "From now on, sign in with the new email address. Your membership, passes and bookings are unchanged.",
    }),
    text: [
      `Hello ${recipientName},`,
      "",
      `The sign-in email address of your CSC Circle account was changed to ${masked} on ${changedAt} (IST).`,
      "If you made this change, you do not need to do anything.",
      "",
      `If you did not make this change, write to ${config.support} immediately so that we can secure your account.`,
      "",
      "— Coimbatore Startup Community",
    ].join("\n"),
  };
}

export async function sendEmailChangedNotice({ previousEmail, newEmail, name }: { previousEmail: string; newEmail: string; name?: string | null }): Promise<void> {
  await sendCommunityEmail({ to: previousEmail, ...emailChangedMessage({ newEmail, name }), notificationId: `mail-changed-${randomUUID()}` });
}

/** The code for signing in, or for changing the password, formatted with Master Template A (Meraki Editor). */
export function securityCodeMessage({ code, name, purpose }: { code: string; name?: string | null; purpose: "login" | "password_change" }) {
  const config = emailConfiguration();
  const recipientName = name?.trim() || "CSC Circle Member";
  const isLogin = purpose === "login";

  const subject = isLogin
    ? `Your CSC Circle Login Verification Code: ${code} — CSC Circle`
    : `Your Security Verification Code: ${code} — CSC Circle`;

  const codeBoxMarkup = codeBox(
    code,
    isLogin
      ? "If you did not attempt to sign in to CSC Circle, you can safely ignore this email or contact support."
      : "If you did not request to change your password, please sign in to your CSC Circle account immediately, check your recent activity, or contact support.",
  );

  const html = renderMerakiEditorialEmail({
    base: config.base,
    support: config.support,
    badgeText: isLogin ? "CSC INSTANT LOGIN ✦" : "CSC ACCOUNT SECURITY",
    headline: isLogin ? "Sign-in Verification Code" : "Security Verification Code",
    headlineItalic: isLogin ? "Instant Access Passkey" : "Authorized Account Protection",
    greeting: `Hello ${recipientName},`,
    body: isLogin
      ? "Here is your 6-digit verification code to sign in to your Coimbatore Startup Community (CSC Circle) account:"
      : "You requested to update your account password on CSC Circle. Use the 6-digit security verification code below to authorize this change:",
    customMarkup: codeBoxMarkup,
    buttonText: isLogin ? "Open CSC Circle" : "Sign In to CSC Circle",
    buttonUrl: `${config.base}/login`,
    thumbtackNote: isLogin
      ? "Valid for 10 minutes. Never share this single-use verification code with anyone."
      : "Keep your credentials secure. Never share your verification code.",
  });

  const text = isLogin
    ? `
CSC Circle — Login Verification Code

Hello ${recipientName},

Your 6-digit verification code is: ${code}

Use this code to sign in to your Coimbatore Startup Community account.
This code is valid for 10 minutes and can only be used once.

If you did not request this code, please ignore this email or review your account security.

— Coimbatore Startup Community
    `.trim()
    : `
CSC Circle — Account Security Verification

Hello ${recipientName},

You requested to change your password on CSC Circle.
Your 6-digit security code is: ${code}

This code is valid for 10 minutes and can only be used once.

If you did not request this code, please ignore this email or review your account security.

— Coimbatore Startup Community
    `.trim();

  return { subject, text, html };
}

export async function sendSecurityCodeEmail({
  email,
  code,
  name,
  purpose = "password_change",
}: {
  email: string;
  code: string;
  name?: string | null;
  purpose?: "login" | "password_change" | "email_change";
}): Promise<void> {
  const message = purpose === "email_change" ? emailConfirmationCodeMessage(code) : securityCodeMessage({ code, name, purpose });
  await sendCommunityEmail({ to: email, ...message, notificationId: `sec-${randomUUID()}` });
}

/** The confirmation link for a new account, used when the sign-in service could not send its own email. */
export function signupConfirmationMessage({ confirmUrl, name }: { confirmUrl: string; name?: string | null }) {
  const config = emailConfiguration();
  const recipientName = name?.trim() || "CSC Circle Member";
  return {
    subject: "Confirm Your CSC Circle Account",
    html: renderMerakiEditorialEmail({
      base: config.base,
      support: config.support,
      badgeText: "WELCOME TO CSC CIRCLE",
      headline: "Confirm Your Email Address",
      headlineItalic: "One Last Step",
      greeting: `Hello ${recipientName},`,
      body: "Thank you for creating a Coimbatore Startup Community (CSC Circle) account. Please confirm your email address with the button below. After that you can sign in.",
      buttonText: "Confirm My Email",
      buttonUrl: confirmUrl,
      thumbtackNote: "This link works once. If you did not create this account, you can ignore this email.",
    }),
    text: [
      `Hello ${recipientName},`,
      "",
      "Thank you for creating a CSC Circle account. Please confirm your email address by opening this link:",
      confirmUrl,
      "",
      "This link works once. If you did not create this account, you can ignore this email.",
      "",
      "— Coimbatore Startup Community",
    ].join("\n"),
  };
}

export async function sendSignupConfirmationEmail({ email, confirmUrl, name }: { email: string; confirmUrl: string; name?: string | null }): Promise<void> {
  await sendCommunityEmail({ to: email, ...signupConfirmationMessage({ confirmUrl, name }), notificationId: `mail-confirm-${randomUUID()}` });
}

/** The link for choosing a new password, formatted with Master Template A (Meraki Editor). */
export function passwordRecoveryMessage({ actionLink, name }: { actionLink: string; name?: string | null }) {
  const config = emailConfiguration();
  const recipientName = name?.trim() || "CSC Circle Member";
  const subject = "Reset your CSC Circle password";

  const recoveryMarkup = `
    <div style="background-color: #FAF8F5; border-radius: 16px; border: 1px solid #E2E8F0; padding: 18px 16px; text-align: center; margin: 18px 0; box-sizing: border-box;">
      <p style="font-size: 12px; line-height: 1.6; color: #64748B; margin: 0;">
        This password reset link is valid for 1 hour. If you didn't request a password reset, you can safely ignore this email.
      </p>
    </div>
  `;

  const html = renderMerakiEditorialEmail({
    base: config.base,
    support: config.support,
    badgeText: "CSC PASSWORD RECOVERY",
    headline: "Reset Your Password",
    headlineItalic: "Authorized Account Recovery",
    greeting: `Hello ${recipientName},`,
    body: "We received a request to reset your password for your CSC Circle account. Click the button below to choose a new password:",
    customMarkup: recoveryMarkup,
    buttonText: "Reset My Password",
    buttonUrl: actionLink,
    thumbtackNote: "This single-use password reset link remains active for 1 hour.",
  });

  const text = `
CSC Circle — Password Recovery

Hello ${recipientName},

We received a request to reset your CSC Circle password.
To reset your password, open the link below:

${actionLink}

This link is valid for 1 hour. If you did not request this, you can safely ignore this email.

— Coimbatore Startup Community
  `.trim();

  return { subject, text, html };
}

export async function sendPasswordRecoveryEmail({ email, actionLink, name }: { email: string; actionLink: string; name?: string | null }): Promise<void> {
  await sendCommunityEmail({ to: email, ...passwordRecoveryMessage({ actionLink, name }), notificationId: `pw-reset-${randomUUID()}` });
}
