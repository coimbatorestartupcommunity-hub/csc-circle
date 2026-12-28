"use client";

import * as React from "react";
import { SearchX, Users } from "lucide-react";
import { DirectoryFiltersBar } from "@/components/directory/directory-filters";
import { PersonCard } from "@/components/directory/person-card";
import { StartupCard } from "@/components/directory/startup-card";
import { EmptyState } from "@/components/common/empty-state";
import { CtaLink } from "@/components/common/cta-link";
import { Button } from "@/components/ui/button";
import { directoryChoices, emptyDirectoryFilters, entryKey, filterDirectory, type DirectoryEntry } from "@/lib/services/directory";

/** Startup cards have a picture and are taller, so the two kinds stand in groups of their own. */
const GROUPS = [{ kind: "startup", title: "Startups" }, { kind: "person", title: "Founders and Builders" }] as const;

export function DirectoryClient({ entries }: { entries: DirectoryEntry[] }) {
  const [filters, setFilters] = React.useState(emptyDirectoryFilters);
  const choices = React.useMemo(() => directoryChoices(entries), [entries]);
  const found = React.useMemo(() => filterDirectory(entries, filters), [entries, filters]);

  if (entries.length === 0) {
    return (
      <EmptyState icon={Users} title="No founder is listed yet." description="Add your startup, and the CSC team reviews it before it appears here.">
        <CtaLink href="/profile/startups" size="md">Add your startup</CtaLink>
      </EmptyState>
    );
  }

  return (
    <div className="flex w-full min-w-0 flex-col gap-8">
      <DirectoryFiltersBar filters={filters} choices={choices} onChange={setFilters} resultCount={found.length} totalCount={entries.length} />
      {found.length ? (
        GROUPS.map(({ kind, title }) => {
          const group = found.filter((entry) => entry.kind === kind);
          return group.length ? (
            <section key={kind} aria-label={title} className="flex min-w-0 flex-col gap-5">
              <h2 className="text-xl font-bold tracking-tight text-brand-ink sm:text-2xl">{title}</h2>
              <ul className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-5 md:grid-cols-[repeat(2,minmax(0,1fr))] lg:grid-cols-[repeat(3,minmax(0,1fr))]">
                {group.map((entry) => (
                  <li key={entryKey(entry)} className="min-w-0">{entry.kind === "startup" ? <StartupCard startup={entry.startup} /> : <PersonCard person={entry.person} />}</li>
                ))}
              </ul>
            </section>
          ) : null;
        })
      ) : (
        <EmptyState icon={SearchX} title="Nobody matches this search." description="Try another word, industry, stage or city.">
          <Button type="button" variant="outline" onClick={() => setFilters(emptyDirectoryFilters)}>Clear filters</Button>
        </EmptyState>
      )}
    </div>
  );
}
