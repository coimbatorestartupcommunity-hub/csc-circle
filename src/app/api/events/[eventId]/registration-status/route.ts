import { NextResponse } from "next/server";
import { z } from "zod";
import { signedInAccount } from "@/lib/events/registrant";
import type { RegistrationStatusAnswer } from "@/lib/events/registration-copy";
import { seatsLeft } from "@/lib/events/seats";
import { createAdminClient } from "@/lib/supabase/admin";

const headers = { "Cache-Control": "private, no-store" };

/** What the event page needs before it shows the form: free seats, the signed-in account, and whether it already has a pass. */
export async function GET(_request: Request, { params }: { params: Promise<{ eventId: string }> }) {
  try {
    const { eventId } = await params;
    if (!z.uuid().safeParse(eventId).success) return NextResponse.json({ ok: false, error: "Event not found." }, { status: 404, headers });
    const admin = createAdminClient();
    const [{ data: event, error }, account] = await Promise.all([
      admin.from("events").select("id,capacity,status").eq("id", eventId).maybeSingle(),
      signedInAccount(),
    ]);
    if (error) throw new Error(error.message);
    if (!event || event.status !== "published") return NextResponse.json({ ok: false, error: "Event not found." }, { status: 404, headers });

    const left = await seatsLeft(admin, event);
    const registered = account ? await findRegistration(admin, eventId, account) : null;
    const answer: RegistrationStatusAnswer = { ok: true, seatsLeft: left, signedIn: Boolean(account), email: account?.email ?? null, registered };
    return NextResponse.json(answer, { headers });
  } catch (error) {
    console.error("[events] registration status:", error instanceof Error ? error.message : error);
    return NextResponse.json({ ok: false, error: "Registration status is temporarily unavailable." }, { status: 503, headers });
  }
}

async function findRegistration(admin: ReturnType<typeof createAdminClient>, eventId: string, account: { userId: string; email: string | null }): Promise<RegistrationStatusAnswer["registered"]> {
  const own = (column: string) => (account.email ? `user_id.eq.${account.userId},${column}.eq."${account.email}"` : `user_id.eq.${account.userId}`);
  const [passes, orders] = await Promise.all([
    admin.from("event_registrations").select("id,status,payment,pass_token").eq("event_id", eventId).or(own("source_email")).not("status", "in", "(cancelled,refunded)").order("created_at", { ascending: true }).limit(20),
    admin.from("event_payment_orders").select("id").eq("event_id", eventId).or(own("email")).eq("status", "needs_review").limit(1),
  ]);
  if (passes.error || orders.error) throw new Error((passes.error ?? orders.error)!.message);
  const ready = passes.data.find((pass) => pass.pass_token && ["confirmed", "checked_in"].includes(pass.status) && ["paid", "not_required"].includes(pass.payment));
  if (ready) return { state: "pass", passHref: `/profile/events/${ready.id}` };
  if (orders.data.length) return { state: "payment_review" };
  return passes.data.length ? { state: "pending" } : null;
}
