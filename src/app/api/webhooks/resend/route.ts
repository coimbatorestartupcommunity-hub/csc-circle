import type { SupabaseClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { isValidResendSignature, parseResendEvent } from "@/lib/notifications/resend-webhook";

/** Resend reports here whether an email was delivered or bounced, so the admin pages show the real result. */
export async function POST(request: Request) {
  const secret = process.env.RESEND_WEBHOOK_SECRET?.trim();
  if (!secret) return NextResponse.json({ error: "Not configured." }, { status: 503 });
  const body = await request.text();
  const headers = {
    id: request.headers.get("svix-id"),
    timestamp: request.headers.get("svix-timestamp"),
    signature: request.headers.get("svix-signature"),
  };
  if (!isValidResendSignature(headers, body, secret)) return NextResponse.json({ error: "Invalid signature." }, { status: 401 });

  const event = parseResendEvent(body);
  if (event) {
    const now = new Date().toISOString();
    const change =
      event.outcome === "delivered"
        ? { delivered_at: now, updated_at: now }
        : event.outcome === "bounced"
          ? { status: "failed_permanent", last_error: "EMAIL_BOUNCED", updated_at: now }
          : { last_error: "EMAIL_MARKED_AS_SPAM", updated_at: now };
    const { error } = await createAdminClient().from("notifications").update(change).eq("id", event.notificationId).eq("channel", "email");
    if (error) {
      console.error(`[resend-webhook] could not save an email result: ${error.code}`);
      // Resend tries again when the answer is not 200.
      return NextResponse.json({ error: "Not saved." }, { status: 500 });
    }
    if (event.outcome === "bounced") {
      // An administrator invitation is not in that list. It has its own record, which has to say that nobody received it.
      const { error: failed } = await (createAdminClient() as unknown as SupabaseClient).from("admin_role_invitations")
        .update({ delivery_status: "failed", last_delivery_error: "EMAIL_BOUNCED", updated_at: now }).eq("id", event.notificationId).eq("status", "pending");
      if (failed) return NextResponse.json({ error: "Not saved." }, { status: 500 });
    }
  }
  return NextResponse.json({ received: true });
}
