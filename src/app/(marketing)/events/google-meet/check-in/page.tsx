import Link from "next/link";
import { connection } from "next/server";
import { ArrowLeft } from "lucide-react";
import { Container } from "@/components/common/container";
import { QrCheckInClient, type OnlineSession } from "@/components/events/qr-check-in-client";
import { eventCoverUrl } from "@/lib/events/cover";
import { CHECK_IN_OPENS_BEFORE_MS } from "@/lib/events/google-meet";
import { passKeyFromText } from "@/lib/events/pass-text";
import { createAdminClient } from "@/lib/supabase/admin";
import { read } from "@/lib/supabase/read";
import { nowMs } from "@/lib/time";

export const instant = false;

export const metadata = {
  title: "Online Event Check-in",
  description: "Check in to a CSC online event with your QR pass and join the Google Meet session.",
};

const EVENT_FIELDS = "id,title,slug,starts_at,ends_at,cover_image,settings" as const;

/** The event on the pass in the link, or the next online session. Names, dates and pictures only: the meeting link comes after check-in. */
async function findSession(token: string | undefined): Promise<OnlineSession | null> {
  const admin = createAdminClient();
  const key = passKeyFromText(token);
  if (key && key.by !== "source_email") {
    const data = await read(admin.from("event_registrations").select(`event:events(${EVENT_FIELDS})`).eq(key.by, key.value).limit(1).maybeSingle());
    if (data?.event) return toSession(data.event);
  }
  const events = await read(admin
    .from("events")
    .select(EVENT_FIELDS)
    .eq("status", "published")
    .in("format", ["online", "hybrid"])
    .is("cancelled_at", null)
    .gt("ends_at", new Date(nowMs()).toISOString())
    .order("starts_at", { ascending: true })
    .limit(10));
  const next = events.find((event) => (event.settings as { visibility?: string } | null)?.visibility !== "unlisted");
  return next ? toSession(next) : null;
}

function toSession(event: { id: string; title: string; slug: string; starts_at: string; ends_at: string; cover_image: string | null }): OnlineSession {
  return { title: event.title, slug: event.slug, startsAt: event.starts_at, endsAt: event.ends_at, coverImage: eventCoverUrl(event.id, event.cover_image) };
}

export default async function OnlineCheckInPage({ searchParams }: { searchParams: Promise<{ token?: string; ref?: string }> }) {
  await connection();
  const { token, ref } = await searchParams;
  const pass = [token, ref].find((value): value is string => typeof value === "string" && passKeyFromText(value) !== null);
  const session = await findSession(pass);
  const opensAt = session ? Date.parse(session.startsAt) - CHECK_IN_OPENS_BEFORE_MS : 0;

  return (
    <section className="py-10 sm:py-14">
      <Container className="max-w-xl">
        <Link href="/events" className="mb-4 inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 hover:text-slate-800">
          <ArrowLeft className="size-4" /> Back to Events
        </Link>
        <QrCheckInClient initialToken={pass} session={session} opensAt={session && nowMs() < opensAt ? new Date(opensAt).toISOString() : undefined} />
      </Container>
    </section>
  );
}
