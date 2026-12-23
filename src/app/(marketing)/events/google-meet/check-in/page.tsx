import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { Container } from "@/components/common/container";
import { QrCheckInClient } from "@/components/events/qr-check-in-client";
import { createAdminClient } from "@/lib/supabase/admin";
import { nowMs } from "@/lib/time";

export const instant = false;

export const metadata = {
  title: "CSC Circle — Event Check-in",
  description:
    "Upload your individual event QR code to verify your registration and access the Google Meet session.",
  robots: {
    index: true,
    follow: true,
  },
};

export default async function GoogleMeetCheckInPage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string; ref?: string; test?: string }>;
}) {
  const { token, ref, test } = await searchParams;

  const admin = createAdminClient();
  const { data: event } = await admin
    .from("events")
    .select("id, title, starts_at, status")
    .eq("slug", "csc-joint-online-meeting")
    .maybeSingle();

  const eventTitle = event?.title || "Coimbatore Startup Community (CSC) - Joint Online Meeting";
  const eventStartsAt = event?.starts_at || "2026-11-22T15:00:00+05:30";
  const startsAtMs = new Date(eventStartsAt).getTime();
  const ONE_HOUR_MS = 60 * 60 * 1000;
  const isEarlyLocked = test !== "1" && startsAtMs > 0 && nowMs() < startsAtMs - ONE_HOUR_MS;

  return (
    <section className="py-10 sm:py-14">
      <Container className="max-w-xl">
        <div className="mb-4">
          <Link
            href="/events"
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 hover:text-slate-800"
          >
            <ArrowLeft className="size-4" /> Back to Events
          </Link>
        </div>

        <QrCheckInClient
          initialToken={token || ref}
          isEarlyLocked={isEarlyLocked}
          eventTitle={eventTitle}
          startsAt={eventStartsAt}
        />
      </Container>
    </section>
  );
}
