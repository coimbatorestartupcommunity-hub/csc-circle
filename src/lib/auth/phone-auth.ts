import "server-only";
import { randomBytes } from "node:crypto";
import { distributedRateLimit } from "@/lib/rate-limit";
import { createAdminClient } from "@/lib/supabase/admin";
import { enqueueWhatsAppNotification } from "@/lib/notifications/whatsapp-outbox";
import { createOneTimeCode, redeemOneTimeCode } from "@/lib/auth/one-time-codes";
import { sendSecurityCodeEmail } from "@/lib/auth/security-code";
import { siteConfig } from "@/lib/content/site";
import { phoneKey } from "@/lib/phone/key";

/** Accounts created by a WhatsApp sign-in carry this placeholder until the member adds an email address. */
const PHONE_ONLY_EMAIL = /^phone_\d+@login\.csc\.internal$/i;
export function isPhoneOnlyEmail(email: string | null | undefined): boolean {
  return PHONE_ONLY_EMAIL.test(email ?? "");
}

export type PhoneCodeMatch = {
  /** The account whose own email address received the code. Null when the code went to the number itself on WhatsApp. */
  accountId: string | null;
};

type PhoneAccount = { accountId: string; email: string; name: string | null; verified: boolean; phoneOnly: boolean };

/** Accounts that list this number, best match first. The number is compared as a whole, including the country code. */
async function accountsForPhone(phone: string): Promise<PhoneAccount[]> {
  const { data, error } = await createAdminClient().rpc("csc_accounts_for_phone", { p_phone: phone });
  if (error) throw new Error(`Accounts for this number could not be read (${error.code ?? "unknown"}).`);
  return (data ?? []).map((row) => ({
    accountId: row.account_id,
    email: row.email,
    name: row.full_name,
    verified: row.verified,
    phoneOnly: row.phone_only,
  }));
}

/**
 * One code per number every 30 seconds and eight an hour. Counted in the database, because the website, the member area
 * and the WhatsApp LOGIN message run on different servers.
 */
export async function phoneCodeLimit(phone: string): Promise<"allowed" | "wait" | "too_many"> {
  const admin = createAdminClient();
  const number = phoneKey(phone);
  if (!(await distributedRateLimit(admin, "phone-code-gap", number, 1, 30_000)).allowed) return "wait";
  if (!(await distributedRateLimit(admin, "phone-code-hour", number, 8, 3_600_000)).allowed) return "too_many";
  return "allowed";
}

/**
 * Creates a 6-digit code for a phone number and sends it.
 *
 * WhatsApp: the code goes to the number. Whoever enters it has the phone in their hands.
 * Email: the code goes only to the address of an account that lists the number, never to an address given by the caller,
 * and it opens that one account. It says nothing about who owns the number.
 */
export async function sendPhoneOtp({
  phone,
  channel = "whatsapp",
}: {
  phone: string;
  channel?: "whatsapp" | "email";
}): Promise<{ success: boolean; phone: string; error?: string; whatsappDelivered?: boolean | null }> {
  const number = phoneKey(phone);
  if (number.length < 11) {
    return { success: false, phone: "", error: "Please enter a valid 10-digit mobile number." };
  }

  const account = channel === "email" ? (await accountsForPhone(number)).find((a) => !a.phoneOnly) : undefined;
  // The caller is told the same thing whether or not an account exists, so this page cannot be used to look people up.
  if (channel === "email" && !account) return { success: true, phone: number, whatsappDelivered: null };

  let code: string;
  try {
    code = await createOneTimeCode({ kind: "phone_login_otp", key: number, accountId: account?.accountId ?? null });
  } catch (saveError) {
    console.error("[phone-auth]", saveError instanceof Error ? saveError.message : "code could not be saved");
    return { success: false, phone: number, error: "We could not create a code right now. Please try again in a moment." };
  }

  if (account) {
    try {
      await sendSecurityCodeEmail({ email: account.email, code, name: account.name, purpose: "login" });
    } catch (mailError) {
      console.error("[phone-auth] code email failed:", mailError instanceof Error ? mailError.message : "unknown error");
      return { success: false, phone: number, error: "We could not send the email right now. Please try again in a moment." };
    }
    return { success: true, phone: number, whatsappDelivered: null };
  }

  const sent = await enqueueWhatsAppNotification({
    recipientPhone: number,
    text:
      `🔐 *CSC Circle Login Verification*\n\n` +
      `Your 6-digit verification code is: *${code}*\n\n` +
      `Use this code to sign in to your Coimbatore Startup Community account.\n` +
      `Valid for 10 minutes. Please do not share this code with anyone.\n\n` +
      `*Coimbatore Startup Community*`,
    messageType: "phone_login_otp",
    // Authentication template (Meta requires this category for one-time codes). Plain text is the fallback.
    templateName: "csc_login_otp",
    templateVariables: [code],
    templateButtonParameter: code,
  });
  return { success: true, phone: number, whatsappDelivered: sent.success && sent.delivered !== false };
}

/** Checks a code for this number and uses it up. Returns null when it is wrong, expired or already used. */
export async function verifyPhoneOtpCode(phone: string, code: string): Promise<PhoneCodeMatch | null> {
  const number = phoneKey(phone);
  return number.length < 11 ? null : redeemOneTimeCode({ kind: "phone_login_otp", key: number, code });
}

/**
 * An address that was never confirmed may have been registered by somebody else, together with a password of their choice.
 * The owner of the address has just proved it, so the address is confirmed and that password stops working. The member can
 * set a new one with "Forgot password" or in the profile settings.
 */
async function claimUnconfirmedAccount(user: { id: string; email_confirmed_at?: string | null }): Promise<void> {
  if (user.email_confirmed_at) return;
  const { error } = await createAdminClient().auth.admin.updateUserById(user.id, {
    email_confirm: true,
    password: randomBytes(36).toString("base64url"),
  });
  if (error) throw new Error(`The account could not be confirmed (${error.code ?? "unknown"}).`);
}

export type PhoneSignIn = { userId: string; email: string; isNewUser: boolean; needsEmailPrompt: boolean };

/**
 * The account a checked code opens, or null when there is none yet.
 * An emailed code opens the account it was sent to. A WhatsApp code opens the account on which this number was confirmed.
 * A number that somebody only typed (in a profile, a membership claim or the survey) proves nothing and opens nothing:
 * the person adds their email address next, confirms it with a code, and is taken to their existing account.
 */
export async function findPhoneSignIn(phone: string, match: PhoneCodeMatch): Promise<PhoneSignIn | null> {
  if (match.accountId) {
    const { data, error } = await createAdminClient().auth.admin.getUserById(match.accountId);
    if (error || !data.user?.email) return null;
    await claimUnconfirmedAccount(data.user);
    return { userId: data.user.id, email: data.user.email, isNewUser: false, needsEmailPrompt: false };
  }
  const account = (await accountsForPhone(phone)).find((a) => a.verified);
  if (!account) return null;
  return { userId: account.accountId, email: account.email, isNewUser: false, needsEmailPrompt: account.phoneOnly };
}

/** Creates the account for a number that was just confirmed with a WhatsApp code and has no account yet. */
export async function createPhoneAccount(phone: string): Promise<PhoneSignIn> {
  const number = phoneKey(phone);
  const admin = createAdminClient();
  const email = `phone_${number}@login.csc.internal`;

  const { data: created, error: createError } = await admin.auth.admin.createUser({
    email,
    email_confirm: true,
    user_metadata: { full_name: "CSC Member", phone: number, whatsapp: number },
  });
  let userId = created?.user?.id ?? null;
  if (!userId) {
    // The placeholder address is already there when an earlier sign-in with this number was never finished.
    const { data: existing, error: lookupError } = await admin.rpc("csc_account_id_by_email", { p_email: email });
    if (lookupError || !existing) throw new Error(`Account could not be created: ${createError?.message ?? "unknown error"}`);
    userId = existing;
  }

  const { error: profileError } = await admin
    .from("profiles")
    .upsert({ id: userId, email, full_name: "CSC Member", display_name: "Member" }, { onConflict: "id", ignoreDuplicates: true });
  if (profileError) throw new Error(`Profile could not be created (${profileError.code ?? "unknown"}).`);
  await confirmPhone(userId, number);
  return { userId, email, isNewUser: Boolean(created?.user), needsEmailPrompt: true };
}

/** Saves a number that was proved with a WhatsApp code. It then belongs to this account only. */
export async function confirmPhone(accountId: string, phone: string): Promise<string> {
  const { data, error } = await createAdminClient().rpc("csc_confirm_phone", { p_account: accountId, p_phone: phone });
  if (error || !data) throw new Error(`The number could not be saved (${error?.code ?? "unknown"}).`);
  return data;
}

/** One-time token that the server exchanges for the member's session cookies. */
export async function createPhoneSessionToken(email: string): Promise<string> {
  const { data, error } = await createAdminClient().auth.admin.generateLink({ type: "magiclink", email });
  const tokenHash = data?.properties?.hashed_token;
  if (error || !tokenHash) throw new Error("The sign-in could not be completed.");
  return tokenHash;
}

export type LinkEmailResult =
  | { ok: true; userId: string; email: string; previousEmail: string | null; joined: boolean }
  | { ok: false; status: number; error: string };

/**
 * Gives an account an email address that its owner has just proved with a code sent to that address.
 *
 * Address not in use: it becomes the account's sign-in email.
 * Address in use by another account: a phone-only account is joined to it. A full account is never merged into another
 * one, so nobody can lose or take over an account here.
 */
export async function linkConfirmedEmail(user: { id: string; email: string | null }, newEmail: string): Promise<LinkEmailResult> {
  const email = newEmail.trim().toLowerCase();
  const admin = createAdminClient();
  const phoneOnly = isPhoneOnlyEmail(user.email);

  const { data: ownerId, error: lookupError } = await admin.rpc("csc_account_id_by_email", { p_email: email });
  if (lookupError) return { ok: false, status: 503, error: "Your email address could not be saved right now. Please try again." };

  if (ownerId && ownerId !== user.id) {
    if (!phoneOnly) {
      return {
        ok: false,
        status: 409,
        error: "This email address already belongs to another CSC Circle account. Sign in with that address, or choose a different one.",
      };
    }
    try {
      const { data: owner, error: ownerError } = await admin.auth.admin.getUserById(ownerId);
      if (ownerError || !owner.user) throw new Error("account not found");
      await claimUnconfirmedAccount(owner.user);
      const { error } = await admin.rpc("csc_join_phone_account", { p_phone_account: user.id, p_email_account: ownerId });
      if (error?.code === "CSC02") {
        return {
          ok: false,
          status: 409,
          error: `Both of your accounts already have a membership, so our team will join them for you. Please write to ${siteConfig.social.adminEmail}.`,
        };
      }
      if (error) throw new Error(error.code ?? "unknown");
    } catch (joinError) {
      console.error("[link-email] accounts could not be joined:", joinError instanceof Error ? joinError.message : "unknown");
      return { ok: false, status: 503, error: "Your mobile number could not be added to your existing account. Please try again." };
    }
    return { ok: true, userId: ownerId, email, previousEmail: null, joined: true };
  }

  // The profile and the membership claim follow the sign-in email by themselves (database trigger).
  const { error } = await admin.auth.admin.updateUserById(user.id, { email, email_confirm: true });
  if (error) {
    console.error("[link-email] email could not be changed:", error.code ?? "unknown");
    return { ok: false, status: 503, error: "Your email address could not be saved right now. Please try again." };
  }
  return { ok: true, userId: user.id, email, previousEmail: phoneOnly ? null : user.email, joined: false };
}
