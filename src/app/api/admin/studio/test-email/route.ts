import { randomUUID } from "node:crypto";
import { z } from "zod";
import { can, getAdminContext } from "@/lib/admin/gate";
import { authResponse, isSafeOrigin, readAuthBody } from "@/lib/auth/http";
import { sendCommunityEmail } from "@/lib/notifications/email";
import { buildEmailSample } from "@/lib/notifications/email-samples";
import { rateLimit } from "@/lib/rate-limit";
import { getAuthUser } from "@/lib/supabase/server";

const bodySchema = z.object({ email: z.string().max(60) });

/** Sends one of the sample emails to the signed-in administrator, and to nobody else. */
export async function POST(request: Request) {
  if (!isSafeOrigin(request)) return authResponse({ error: "Permission denied." }, 403);
  const ctx = await getAdminContext();
  if (ctx.mode !== "live" || !ctx.userId || !can(ctx, "settings.read")) return authResponse({ error: "Permission denied." }, 403);
  if (!rateLimit(`test-email:${ctx.userId}`, 10, 60_000).allowed) return authResponse({ error: "Too many test emails. Please wait a minute and try again." }, 429);

  const body = bodySchema.safeParse(await readAuthBody(request));
  if (!body.success) return authResponse({ error: "This email was not found." }, 404);
  const to = (await getAuthUser())?.email;
  if (!to) return authResponse({ error: "Your account has no email address, so there is nowhere to send the test." }, 409);

  try {
    const sample = await buildEmailSample(body.data.email);
    if (!sample) return authResponse({ error: "This email was not found." }, 404);
    const sent = await sendCommunityEmail({
      to,
      ...sample.message,
      subject: `[Test] ${sample.message.subject}`.slice(0, 180),
      notificationId: `test-${randomUUID()}`,
      viaResend: sample.resend,
    });
    if (!sent.accepted?.length) throw new Error("not accepted");
    return authResponse({ ok: true, to });
  } catch (error) {
    console.error("[studio] test email failed:", error instanceof Error ? error.message : "unknown error");
    return authResponse({ error: "The test email could not be sent. Maintenance Controls shows whether email is working." }, 502);
  }
}
