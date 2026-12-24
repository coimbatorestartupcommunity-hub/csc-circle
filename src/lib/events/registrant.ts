import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { NextRequest } from "next/server";
import { isPhoneOnlyEmail } from "@/lib/auth/phone-auth";
import { findValidWaitlistInvite } from "@/lib/events/waitlist";
import { clientIp, distributedRateLimit } from "@/lib/rate-limit";
import type { Database } from "@/lib/supabase/database.types";
import { createClient } from "@/lib/supabase/server";
import { registrationRequestSchema, type RegistrationRequest } from "@/lib/validations/registration";

export interface Registrant {
  userId: string;
  data: RegistrationRequest;
  /** The person came with a valid waitlist link for this event, so closed registration does not stop them. */
  invited: boolean;
}

type Refusal = { error: string; status: number; retryAfter?: number };

/** The confirmed email address of the signed-in account. Null without one, for example after a sign-in with only a mobile number. */
export async function signedInAccount(): Promise<{ userId: string; email: string | null } | null> {
  const { data: { user } } = await (await createClient()).auth.getUser();
  if (!user) return null;
  const email = user.email?.trim().toLowerCase() ?? "";
  return { userId: user.id, email: user.email_confirmed_at && email && !isPhoneOnlyEmail(email) ? email : null };
}

/**
 * The checks that a free registration and a paid order have in common: readable details, not too many attempts, and a
 * signed-in person who registers with the email address of the own account. The pass is sent to that address, so nobody can
 * register, or read a pass, with somebody else's.
 */
export async function readRegistrant(
  request: NextRequest,
  admin: SupabaseClient<Database>,
  scope: "free-event-registration" | "create-payment-order",
): Promise<{ ok: true; registrant: Registrant } | ({ ok: false } & Refusal)> {
  const refuse = (error: string, status: number, retryAfter?: number) => ({ ok: false as const, error, status, retryAfter });

  if (!request.headers.get("content-type")?.toLowerCase().startsWith("application/json")) return refuse("The registration could not be read.", 415);
  if (Number(request.headers.get("content-length") ?? 0) > 16_384) return refuse("The registration is too long.", 413);
  const parsed = registrationRequestSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return refuse(parsed.error.issues[0]?.message ?? "Please check the registration details and try again.", 422);
  const data = parsed.data;

  const account = await signedInAccount();
  if (!account) return refuse("Please sign in to register for this event.", 401);
  if (!account.email) return refuse("Please add your email address to your account first. Your entry pass is sent there.", 403);
  if (account.email !== data.email) return refuse(`Please use the email address of your account: ${account.email}`, 403);

  // Many people at one venue share an internet connection, so the limit per connection is generous.
  const limits = [
    await distributedRateLimit(admin, `${scope}-ip`, clientIp(request), 40, 300_000),
    await distributedRateLimit(admin, `${scope}-email`, data.email, 8, 600_000),
  ];
  const blocked = limits.find((limit) => !limit.allowed);
  if (blocked) return refuse("Too many attempts. Please wait a few minutes and try again.", 429, blocked.retryAfter || 300);

  let invited = false;
  if (data.waitlistInviteToken) {
    const invite = await findValidWaitlistInvite(admin as unknown as SupabaseClient, data.waitlistInviteToken);
    if (!invite || invite.event_id !== data.eventId) return refuse("This waitlist link is invalid or has expired. Please contact the organisers.", 403);
    if (invite.email.trim().toLowerCase() !== data.email) return refuse(`This seat was offered to ${invite.email}. Please sign in with that email address.`, 403);
    if (data.attendeeCount !== 1) return refuse("A waitlist link is for one seat. Please set the number of attendees to 1.", 422);
    invited = true;
  }
  return { ok: true, registrant: { userId: account.userId, data, invited } };
}
