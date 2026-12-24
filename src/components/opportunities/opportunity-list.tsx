"use client";

import * as React from "react";
import Image from "next/image";
import Link from "next/link";
import { Building2, CalendarDays, MapPin, Search } from "lucide-react";
import { Input } from "@/components/ui/input";

export interface OpportunityItem {
  id: string;
  slug: string;
  title: string;
  category: string;
  organization?: string | null;
  summary?: string | null;
  location?: string | null;
  participationMode?: string | null;
  deadline?: string | null;
  orgLogoPath?: string | null;
}

/** Up to three equal columns, so the cards always end where the search box and the form end. */
const COLUMNS = ["", "sm:grid-cols-2", "sm:grid-cols-2 lg:grid-cols-3"];

function toDeadline(value: string | null | undefined): string | null {
  if (!value) return null;
  const date = new Date(`${value}T00:00:00+05:30`);
  return Number.isNaN(date.getTime())
    ? null
    : new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeZone: "Asia/Kolkata" }).format(date);
}

/** Published opportunities with a search box. The page shows this only when something is published. */
export function OpportunityList({ opportunities }: { opportunities: OpportunityItem[] }) {
  const [query, setQuery] = React.useState("");
  const words = query.trim().toLowerCase();
  const shown = words
    ? opportunities.filter((item) =>
        [item.title, item.organization, item.category, item.summary, item.location]
          .some((text) => text?.toLowerCase().includes(words)))
    : opportunities;

  return (
    <div className="flex w-full flex-col gap-5">
      <div className="relative w-full">
        <Search className="pointer-events-none absolute left-4 top-1/2 size-4 -translate-y-1/2 text-brand-muted" aria-hidden />
        <Input
          type="search"
          aria-label="Search opportunities"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Search by title, organization or category"
          className="h-12 w-full rounded-2xl border-brand-border bg-brand-white pl-11 text-sm"
        />
      </div>

      {shown.length > 0 ? (
        <ul className={`grid gap-5 ${COLUMNS[Math.min(opportunities.length, COLUMNS.length) - 1]}`}>
          {shown.map((item) => {
            const deadline = toDeadline(item.deadline);
            const place = [item.location, item.participationMode].filter(Boolean).join(" · ");
            return (
              <li key={item.id} className="h-full min-w-0">
                <Link
                  href={`/opportunities/${item.slug}`}
                  className="group flex h-full flex-col gap-3 rounded-2xl border border-brand-border bg-brand-white p-5 transition-shadow hover:shadow-md focus-visible:outline-2 focus-visible:outline-brand-ink"
                >
                  <span className="flex items-center gap-3">
                    {item.orgLogoPath ? (
                      <Image
                        src={`/api/cms/image?path=${encodeURIComponent(item.orgLogoPath)}`}
                        alt=""
                        width={40}
                        height={40}
                        unoptimized
                        className="size-10 shrink-0 rounded-full object-contain ring-1 ring-brand-border"
                      />
                    ) : (
                      <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-brand-blue/40 text-brand-ink">
                        <Building2 className="size-5" aria-hidden />
                      </span>
                    )}
                    <span className="text-xs font-semibold text-brand-accent">{item.category}</span>
                  </span>
                  <span className="break-words text-base font-bold text-brand-ink transition-colors group-hover:text-brand-accent">{item.title}</span>
                  {item.organization ? <span className="text-sm font-medium text-brand-secondary">{item.organization}</span> : null}
                  {item.summary ? <span className="line-clamp-3 text-sm leading-relaxed text-brand-secondary">{item.summary}</span> : null}
                  {place || deadline ? (
                    <span className="mt-auto flex flex-wrap items-center gap-x-4 gap-y-1 pt-2 text-xs text-brand-muted">
                      {place ? <span className="inline-flex items-center gap-1"><MapPin className="size-3.5" aria-hidden />{place}</span> : null}
                      {deadline ? <span className="inline-flex items-center gap-1"><CalendarDays className="size-3.5" aria-hidden />Apply by {deadline}</span> : null}
                    </span>
                  ) : null}
                </Link>
              </li>
            );
          })}
        </ul>
      ) : (
        <p role="status" className="rounded-2xl border border-dashed border-brand-border bg-brand-white p-8 text-center text-sm text-brand-secondary">
          Nothing matches “{query.trim()}”.
        </p>
      )}
    </div>
  );
}
