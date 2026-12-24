import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { authResponse, readAuthBody } from "@/lib/auth/http";
import { distributedRateLimit } from "@/lib/rate-limit";
import { createOneTimeCode, emailChangeKey } from "@/lib/auth/one-time-codes";
import { isPhoneOnlyEmail } from "@/lib/auth/phone-auth";
import { sendSecurityCodeEmail } from "@/lib/auth/security-code";
import { linkEmailAddressSchema } from "@/lib/validations/auth";

/** Step 1 of adding or changing the email address: a code goes to the new address, so only its owner can use it. */
export async function POST(request: Request) {
  try {
    const sb = await createClient();
    const { data: { user }, error: userError } = await sb.auth.getUser();
    if (userError || !user) return authResponse({ error: "Please sign in again to continue." }, 401);

    const parsed = linkEmailAddressSchema.safeParse((await readAuthBody(request))?.email);
    if (!parsed.success || isPhoneOnlyEmail(parsed.data)) return authResponse({ error: "Please enter a valid email address." }, 422);
    const email = parsed.data;
    if (email === user.email?.toLowerCase()) return authResponse({ error: "This is already the email address of your account." }, 409);

    const admin = createAdminClient();
    if (!(await distributedRateLimit(admin, "email-code-gap", user.id, 1, 30_000)).allowed) {
      return authResponse({ error: "A code was sent a moment ago. Please wait 30 seconds before asking for another one." }, 429);
    }
    const perMember = await distributedRateLimit(admin, "email-code-member", user.id, 8, 3_600_000);
    const perAddress = perMember.allowed && (await distributedRateLimit(admin, "email-code-address", email, 5, 3_600_000)).allowed;
    if (!perAddress) return authResponse({ error: "Too many codes were requested. Please try again in an hour." }, 429);

    const code = await createOneTimeCode({ kind: "auth_security_code", key: emailChangeKey(user.id, email) });
    try {
      await sendSecurityCodeEmail({ email, code, purpose: "email_change" });
    } catch (mailError) {
      console.error("[link-email/send-code]", mailError instanceof Error ? mailError.message : "unknown error");
      return authResponse({ error: "We could not send the email. Please check the address and try again." }, 502);
    }
    // The answer never says whether the address already has an account.
    return authResponse({ ok: true, email });
  } catch (error) {
    console.error("[link-email/send-code]", error instanceof Error ? error.message : "unknown error");
    return authResponse({ error: "The code could not be sent right now. Please try again in a moment." }, 503);
  }
}
