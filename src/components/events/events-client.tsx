"use client";

import * as React from "react";
import { LayoutGrid, CalendarRange, CalendarX } from "lucide-react";
import { cn } from "cn";
import { EventCard } from "@/components/events/event-card";
import { EventCalendar } from "@/components/events/event-calendar";
import { EmptyState } from "@/components/common/empty-state";
import { CtaLink } from "@/components/common/cta-link";
import { eventCategoryLabels } from "@/lib/content/taxonomy";
import type { EventCategory, EventRecord } from "@/types";

type View = "list" | "calendar";

export function EventsClient({ events }: { events: EventRecord[] }) {
  const [view, setView] = React.useState<View>("list");
  const [category, setCategory] = React.useState<EventCategory | "all">("all");

  const categories = React.useMemo(() => {
    const set = new Set<EventCategory>();
    events.forEach((e) => set.add(e.category));
    return Array.from(set);
  }, [events]);

  const filtered = React.useMemo(
    () =>
      category === "all"
        ? events
        : events.filter((e) => e.category === category),
    [events, category],
  );

  if (events.length === 0) {
    return (
      <EmptyState
        icon={CalendarX}
        title="The Next CSC Gathering Is in the Works."
        description="Join the community to hear about upcoming opportunities to connect and collaborate."
      >
        <CtaLink href="/login" size="md">
          Join the Community
        </CtaLink>
      </EmptyState>
    );
  }

  return (
    <div className="flex flex-col gap-8">
      {/* Category filters + view toggle */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap gap-2" role="group" aria-label="Filter by category">
          <CategoryChip
            active={category === "all"}
            onClick={() => setCategory("all")}
          >
            All
          </CategoryChip>
          {categories.map((c) => (
            <CategoryChip
              key={c}
              active={category === c}
              onClick={() => setCategory(c)}
            >
              {eventCategoryLabels[c]}
            </CategoryChip>
          ))}
        </div>

        <div className="inline-flex gap-1 rounded-full bg-brand-cloud p-1 ring-1 ring-brand-border">
          <ViewToggle
            active={view === "list"}
            onClick={() => setView("list")}
            label="List view"
          >
            <LayoutGrid className="size-4" />
          </ViewToggle>
          <ViewToggle
            active={view === "calendar"}
            onClick={() => setView("calendar")}
            label="Calendar view"
          >
            <CalendarRange className="size-4" />
          </ViewToggle>
        </div>
      </div>

      {filtered.length === 0 ? (
        <EmptyState
          title="No events in this category."
          description="Try a different category to see more."
        />
      ) : view === "list" ? (
        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {filtered.map((event) => (
            <EventCard
              key={event.id}
              event={event}
              href={`/events/${event.slug}`}
            />
          ))}
        </div>
      ) : (
        <EventCalendar events={filtered} />
      )}
    </div>
  );
}

function CategoryChip({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={cn(
        "rounded-full px-3.5 py-1.5 text-sm font-medium transition-colors focus-visible:ring-3 focus-visible:ring-ring/50",
        active
          ? "bg-brand-ink text-brand-white"
          : "bg-brand-cloud text-brand-secondary ring-1 ring-brand-border hover:text-brand-ink",
      )}
    >
      {children}
    </button>
  );
}

function ViewToggle({
  active,
  onClick,
  label,
  children,
}: {
  active: boolean;
  onClick: () => void;
  label: string;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      aria-label={label}
      title={label}
      className={cn(
        "flex size-8 items-center justify-center rounded-full transition-colors focus-visible:ring-3 focus-visible:ring-ring/50",
        active
          ? "bg-brand-white text-brand-ink shadow-sm"
          : "text-brand-muted hover:text-brand-ink",
      )}
    >
      {children}
    </button>
  );
}
