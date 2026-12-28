import Link from "next/link";
import { ArrowRight, CalendarDays, MapPin, UsersRound, Video } from "lucide-react";
import { Section, SectionHeading } from "@/components/common/section";
import { StaggerContainer, StaggerItem } from "@/components/motion";
import { formatEventDate } from "@/lib/format";
import { pastEvents } from "@/lib/services/community";

/** What has taken place so far, with the number of guests who were checked in. */
export async function PastEvents() {
  const events = await pastEvents(3).catch(() => []);
  if (!events.length) return null;
  return (
    <Section className="bg-brand-white">
      <SectionHeading eyebrow="Past events" title="What We Have Done Together." description="Every number is the count of guests who were checked in." />
      <StaggerContainer className="mt-12 grid gap-5 md:grid-cols-2 lg:grid-cols-3">
        {events.map((event) => (
          <StaggerItem key={event.id} className="h-full">
            <Link href={event.href} className="group flex h-full min-w-0 flex-col gap-4 rounded-3xl bg-brand-cloud p-6 ring-1 ring-brand-border transition hover:ring-brand-ink/20 focus-visible:ring-3 focus-visible:ring-ring/50">
              <h3 className="text-lg leading-snug font-semibold [overflow-wrap:anywhere] text-brand-ink">{event.title}</h3>
              <ul className="flex flex-col gap-2 text-sm text-brand-secondary">
                <li className="flex items-center gap-2"><CalendarDays className="size-4 shrink-0 text-brand-accent" aria-hidden />{formatEventDate(event.startsAt)}</li>
                <li className="flex items-center gap-2">{event.online ? <Video className="size-4 shrink-0 text-brand-accent" aria-hidden /> : <MapPin className="size-4 shrink-0 text-brand-accent" aria-hidden />}{event.online ? "Online" : "In person"}</li>
                {event.guests ? <li className="flex items-center gap-2"><UsersRound className="size-4 shrink-0 text-brand-accent" aria-hidden />{event.guests} guests</li> : null}
              </ul>
              <span className="mt-auto inline-flex items-center gap-1.5 text-sm font-semibold text-brand-accent">{event.hasStory ? "Read the story" : "View the event"} <ArrowRight className="size-4 transition-transform group-hover:translate-x-1" aria-hidden /></span>
            </Link>
          </StaggerItem>
        ))}
      </StaggerContainer>
    </Section>
  );
}
