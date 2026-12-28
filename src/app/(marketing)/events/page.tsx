import { Suspense } from "react";
import type { Metadata } from "next";
import { Sparkles } from "lucide-react";
import { Container } from "@/components/common/container";
import { PageHero } from "@/components/common/page-hero";
import { ConfirmedDates } from "@/components/events/confirmed-dates";
import { FeaturedEventNotices } from "@/components/events/featured-event-notices";
import { EventsClient } from "@/components/events/events-client";
import { EventProposalForm } from "@/components/events/event-proposal-form";
import { getPublicEvents } from "@/lib/services/public-data";
import { siteConfig } from "@/lib/content/site";

export const metadata: Metadata = {
  title: "Events & Booking — CSC Circle",
  description:
    "Discover CSC Circle founder meetups, networking events, pitch sessions and workshops, in person and online, across Coimbatore's entrepreneurial ecosystem.",
  alternates: { canonical: "/events" },
  openGraph: {
    title: "Events & Booking · CSC Circle",
    description:
      "Real conversations. Real connections. Real opportunities — CSC Circle events in Coimbatore.",
    url: `${siteConfig.url}/events`,
  },
};

export default async function EventsPage() {
  const events = await getPublicEvents();
  const hasUpcoming = events.some((event) => event.registrationState !== "completed");

  return (
    <>
      <PageHero
        eyebrow="Events & Booking"
        title="Events & Community Gatherings"
        description="Discover CSC Circle meetups, pitch sessions, workshops, and opportunities to connect with Coimbatore's entrepreneurial community. All times in India Standard Time (IST)."
      />

      <section className="py-14 sm:py-16 lg:py-20">
        <Container className="flex flex-col gap-12">
          <FeaturedEventNotices />

          <div className="w-full space-y-5">
            <div>
              <p className="text-sm font-semibold uppercase tracking-[0.16em] text-brand-accent">
                Meet, learn, and build together
              </p>
              <h2 className="mt-1 text-2xl font-semibold text-brand-ink sm:text-3xl">{hasUpcoming || events.length === 0 ? "Upcoming Events" : "Past Events"}</h2>
            </div>
            <EventsClient events={events} />
          </div>

          <Suspense fallback={null}><ConfirmedDates /></Suspense>

          {/* Host or Organize an Event / Community Gathering Proposal Form */}
          <div
            id="host"
            className="flex flex-col gap-6 rounded-3xl border border-brand-border bg-brand-white p-6 sm:p-10 shadow-xs ring-1 ring-brand-border"
          >
            <div className="flex flex-col gap-2">
              <span className="inline-flex w-fit items-center gap-1.5 rounded-full bg-brand-cloud px-3 py-1 text-xs font-semibold text-brand-accent">
                <Sparkles className="size-3.5" /> Community Organizer &amp; Host Desk
              </span>
              <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-brand-ink">
                Host an Event, Workshop, or Founder Gathering
              </h2>
              <p className="max-w-2xl text-xs sm:text-sm leading-relaxed text-brand-secondary">
                Are you a startup founder, community leader, or tech team looking to organize a meetup, hackathon, product demo, or virtual workshop? Propose your session below. Approved events receive ticketing pass generation, check-in infrastructure, and community broadcast outreach.
              </p>
            </div>

            <div className="border-t border-brand-border/60 pt-4">
              <EventProposalForm />
            </div>
          </div>
        </Container>
      </section>
    </>
  );
}
