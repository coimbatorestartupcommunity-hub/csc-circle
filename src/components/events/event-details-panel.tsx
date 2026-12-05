"use client";

import * as React from "react";
import Image from "next/image";
import Link from "next/link";
import {
  CalendarDays,
  Clock,
  MapPin,
  Users,
  Ticket,
  ShieldCheck,
  ArrowRight,
  Video,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { FixtureNotice } from "@/components/common/empty-state";
import { RsvpForm } from "@/components/events/rsvp-form";
import { PaidEventRegistration } from "@/components/events/paid-event-registration";
import { ReviewDialog } from "@/components/reviews/review-dialog";
import { eventCategoryLabels } from "@/lib/content/taxonomy";
import { ResourceContentRenderer } from "@/components/cms/resource-content-renderer";
import {
  formatEventDate,
  formatEventRange,
  formatEventTime,
} from "@/lib/format";
import type { EventRecord } from "@/types";

/** Selected-event summary + info/consent + RSVP interface. */
export function EventDetailsPanel({
  event,
  events,
  onEventChange,
  canRegister = true,
  loginHref = "/login",
}: {
  event: EventRecord;
  events: EventRecord[];
  onEventChange?: (id: string) => void;
  /** When false, show a sign-in prompt instead of the registration form. */
  canRegister?: boolean;
  loginHref?: string;
}) {
  const handleEventChange = onEventChange ?? (() => undefined);
  // Same switch the registration form uses to pick online checkout over the manual UPI flow.
  const onlineCheckout = process.env.NEXT_PUBLIC_CASHFREE_ENABLED === "true";
  const isTimeTba = Boolean(event.timeTba);
  const registrationCover =
    event.slug === "csc-joint-online-meeting" || event.slug === "csc-first-online-google-meet"
      ? "/events/csc-joint-online-meeting-cover.webp"
      : event.coverImage;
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
      : { icon: MapPin, label: "Location", value: event.venue ? `${event.venue}, ${event.location}` : event.location },
    {
      icon: Ticket,
      label: "Admission",
      value: event.admission === "free" ? "Free to attend" : "Paid",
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
      {registrationCover ? (
        <div className="order-first aspect-[4/3] w-full overflow-hidden rounded-2xl bg-brand-white ring-1 ring-brand-border">
          <Image
            src={registrationCover}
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
        <h3 className="text-xl sm:text-2xl font-bold text-brand-ink text-balance">
          {event.title}
        </h3>
        <div className="text-sm leading-relaxed text-brand-secondary">
          <ResourceContentRenderer content={event.description} />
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

      {event.format !== "offline" ? (
        <div className="flex items-center justify-between rounded-xl bg-brand-white px-3.5 py-2 text-xs text-brand-secondary ring-1 ring-brand-border">
          <div className="flex items-center gap-2">
            <Video className="size-4 text-brand-accent shrink-0" />
            <span>Platform: <strong>Google Meet</strong> (Private link dispatched to registered attendees)</span>
          </div>
          <span className="hidden sm:inline-flex text-[11px] text-brand-muted">Check-in unlocks 3h before session</span>
        </div>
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
                  This event is completed. We will notify you with another event. Attendees who participated can submit their ratings and feedback below.
                </p>
              </div>
              <ReviewDialog
                eventId={event.id}
                eventTitle={event.title}
                type="event"
                buttonLabel="Ratings and Review"
                className="min-h-11 shrink-0 px-6 py-2.5 text-sm font-semibold"
              />
            </div>
          </div>
        </div>
      ) : event.registrationState === "closed" ? (
        <div className="border-t border-brand-border pt-6">
          <div className="flex flex-col gap-1 rounded-2xl bg-brand-white p-5 ring-1 ring-brand-border sm:p-6">
            <span className="inline-flex w-fit rounded-full bg-brand-cloud px-3 py-1 text-xs font-semibold text-brand-secondary">
              Registration closed
            </span>
            <h4 className="text-lg font-bold text-brand-ink">Registration for this event is closed</h4>
            <p className="text-sm text-brand-secondary">
              We are no longer accepting new registrations. If you have already registered, your entry pass is still valid. Please bring it to the venue for check-in.
            </p>
          </div>
        </div>
      ) : (
        <div className="border-t border-brand-border pt-6">
          <div className="mb-4">
            <h4 className="text-xl font-bold text-brand-ink">
              {(event.admission === "paid" || event.registrationMode === "paid_upi" || (event.pricePerAttendee ?? 0) > 0)
                ? (onlineCheckout ? "Book Your Ticket · Pay Securely Online" : "Book Your Ticket · Pay via UPI")
                : "Register for Your Spot · Free Admission"}
            </h4>
            <p className="mt-1 text-sm text-brand-secondary">
              {(event.admission === "paid" || event.registrationMode === "paid_upi" || (event.pricePerAttendee ?? 0) > 0)
                ? (onlineCheckout
                    ? "Pay online through the Logic Intelligence platform checkout. Your QR entry pass is emailed as soon as the payment is confirmed."
                    : "Instant automatic confirmation with dynamic QR code and Google Pay, PhonePe, Paytm, or BHIM.")
                : "Instant automatic confirmation with individual QR code and Google Meet access."}
            </p>
          </div>
          <PaidEventRegistration event={event} />
        </div>
      )}
    </div>
  );
}
