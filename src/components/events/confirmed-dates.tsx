import { CalendarDays, Handshake, MapPin, Video } from "lucide-react";
import Link from "next/link";
import { Section } from "@/components/common/section";
import { confirmedDates } from "@/lib/event-plan/confirmed";
import { formatEventDate, formatEventTime } from "@/lib/format";

/** Confirmed dates whose booking is not open yet. Nothing is shown while there is none; the team confirms a date in the event calendar. */
export async function ConfirmedDates({ onEventsPage = false }: { onEventsPage?: boolean }) {
  const dates = await confirmedDates().catch((error: unknown) => {
    console.error("[confirmed-dates]", error instanceof Error ? error.message : "unknown error");
    return null;
  });
  if (!dates?.length) return null;
  const list = (
    <section aria-labelledby="confirmed-dates" className="flex flex-col gap-5">
      <div>
        <h2 id="confirmed-dates" className="text-2xl font-semibold text-brand-ink sm:text-3xl">Save the Date</h2>
        <p className="mt-1 text-sm text-brand-secondary">These dates are confirmed. {onEventsPage ? "Booking opens here on this page." : <>Booking opens on the <Link href="/events" className="font-semibold text-brand-accent underline underline-offset-2">events page</Link>.</>}</p>
      </div>
      <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {dates.map((date) => (
          <li key={date.id} className="flex min-w-0 flex-col gap-3 rounded-2xl border border-brand-border bg-brand-white p-5">
            <h3 className="text-base font-semibold break-words text-brand-ink">{date.title}</h3>
            <p className="flex items-start gap-2 text-sm text-brand-secondary"><CalendarDays className="mt-0.5 size-4 shrink-0 text-brand-accent" aria-hidden />{formatEventDate(date.startsAt)}, {formatEventTime(date.startsAt)} to {formatEventTime(date.endsAt)}</p>
            <p className="flex items-start gap-2 text-sm text-brand-secondary">{date.online ? <Video className="mt-0.5 size-4 shrink-0 text-brand-accent" aria-hidden /> : <MapPin className="mt-0.5 size-4 shrink-0 text-brand-accent" aria-hidden />}<span className="min-w-0 break-words">{date.place || "The place will be announced"}</span></p>
            <Link href={`/collaborations?event=${encodeURIComponent(`${date.title}, ${formatEventDate(date.startsAt)}`)}#propose`} className="mt-auto inline-flex h-10 items-center justify-center gap-2 rounded-xl border border-brand-border px-4 text-sm font-semibold text-brand-ink hover:bg-brand-cloud focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/50"><Handshake className="size-4" aria-hidden />Become a Partner or Sponsor</Link>
          </li>
        ))}
      </ul>
    </section>
  );
  return onEventsPage ? list : <Section className="bg-brand-white">{list}</Section>;
}
