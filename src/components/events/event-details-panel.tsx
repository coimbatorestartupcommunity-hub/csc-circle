"use client";

import * as React from "react";
import Image from "next/image";
import {
  CalendarDays,
  Clock,
  MapPin,
  Users,
  Ticket,
  Video,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { FixtureNotice } from "@/components/common/empty-state";
import { EventRegistration } from "@/components/events/event-registration";
import { ForGuests } from "@/components/reviews/for-guests";
import { ReviewDialog } from "@/components/reviews/review-dialog";
import { eventCategoryLabels } from "@/lib/content/taxonomy";
import { ContentRenderer } from "@/components/common/content-renderer";
import { isPaidEvent, priceText } from "@/lib/events/registration-copy";
import { formatEventDate, formatEventTime } from "@/lib/format";
import type { EventRecord } from "@/types";

/** One event: cover, facts, and the registration that fits its state. */
export function EventDetailsPanel({ event }: { event: EventRecord }) {
  const isTimeTba = Boolean(event.timeTba);
  const facts: { icon: React.ElementType; label: string; value: string }[] = [
    { icon: CalendarDays, label: "Date", value: formatEventDate(event.startsAt) },
    {
      icon: Clock,
      label: "Time",
      value: isTimeTba
        ? "To be announced"
        : `${formatEventTime(event.startsAt)} – ${formatEventTime(event.endsAt)} IST`,
    },
    event.format === "online"
      ? { icon: Video, label: "Format", value: "Online (Google Meet)" }
      : { icon: MapPin, label: "Location", value: [event.venue, event.location].filter(Boolean).join(", ") || "To be announced" },
    {
      icon: Ticket,
      label: "Admission",
      value: isPaidEvent(event) ? `${priceText(event)} per person` : "Free to attend",
    },
  ];
  if (event.capacity) {
    facts.push({
      icon: Users,
      label: "Capacity",
      value: `${event.capacity} attendees`,
    });
  }

  return (
    <div className="flex flex-col gap-4 sm:gap-5 rounded-[2rem] bg-brand-cloud p-4 sm:p-7 ring-1 ring-brand-border">
      {event.coverImage ? (
        <div className="order-first aspect-[4/3] w-full overflow-hidden rounded-2xl bg-brand-white ring-1 ring-brand-border">
          <Image
            src={event.coverImage}
            alt={`${event.title} event banner`}
            width={1200}
            height={900}
            className="size-full object-cover"
            priority
            unoptimized
          />
        </div>
      ) : null}

      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="secondary" className="bg-brand-white text-brand-secondary">
            {eventCategoryLabels[event.category]}
          </Badge>
          {event.isFixture ? <FixtureNotice /> : null}
        </div>
        <h1 className="text-xl font-bold text-balance text-brand-ink sm:text-2xl">{event.title}</h1>
        <div className="text-sm leading-relaxed text-brand-secondary">
          <ContentRenderer content={event.description} />
        </div>
      </div>

      {/* Two cards per row: Date and Time, then Location and Admission. Larger type and no truncation. */}
      <dl className="grid grid-cols-1 gap-3 min-[420px]:grid-cols-2">
        {facts.map((fact) => (
          <div
            key={fact.label}
            className="flex min-h-[4.5rem] items-start gap-3 rounded-2xl bg-brand-white p-4 ring-1 ring-brand-border"
          >
            <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-brand-cloud">
              <fact.icon className="size-4.5 text-brand-accent" aria-hidden />
            </span>
            <div className="flex min-w-0 flex-col gap-0.5">
              <dt className="text-xs font-medium tracking-wide text-brand-muted uppercase">
                {fact.label}
              </dt>
              <dd className="text-sm font-semibold leading-snug text-brand-ink sm:text-base">{fact.value}</dd>
            </div>
          </div>
        ))}
      </dl>

      {event.format === "online" || event.format === "hybrid" ? (
        <p className="flex items-start gap-2 rounded-xl bg-brand-white px-3.5 py-2.5 text-xs leading-relaxed text-brand-secondary ring-1 ring-brand-border">
          <Video className="mt-0.5 size-4 shrink-0 text-brand-accent" aria-hidden />
          <span>{event.format === "hybrid" ? "You can also attend online on" : "The session takes place on"} <strong>Google Meet</strong>. The link is private: registered attendees receive it at the online check-in, which opens one hour before the start.</span>
        </p>
      ) : null}
      {event.registrationState === "completed" ? (
        <div className="border-t border-brand-border pt-6">
          <div className="flex flex-col gap-4 rounded-2xl bg-brand-white p-5 ring-1 ring-brand-border sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="flex flex-col gap-1">
                <span className="inline-flex w-fit rounded-full bg-brand-cloud px-3 py-1 text-xs font-semibold text-brand-secondary">
                  Completed
                </span>
                <h4 className="text-lg font-bold text-brand-ink">This event has been completed</h4>
                <p className="text-sm text-brand-secondary">
                  Thank you to everybody who took part. Guests who were checked in can rate the event in their CSC profile.
                </p>
              </div>
              <ForGuests eventId={event.id}>
                <ReviewDialog
                  eventId={event.id}
                  eventTitle={event.title}
                  type="event"
                  buttonLabel="Ratings and Review"
                  className="min-h-11 shrink-0 px-6 py-2.5 text-sm font-semibold"
                />
              </ForGuests>
            </div>
          </div>
        </div>
      ) : (
        <div className="border-t border-brand-border pt-6">
          <EventRegistration event={event} />
        </div>
      )}
    </div>
  );
}
