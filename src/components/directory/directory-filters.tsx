"use client";

import { Search, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { emptyDirectoryFilters, type DirectoryFilters } from "@/lib/services/directory";

const FIELD = "h-11 w-full min-w-0 rounded-lg border border-brand-border bg-white px-3 text-sm text-brand-ink focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/50";
const SELECTS = [["industry", "Industry", "All industries"], ["stage", "Stage", "All stages"], ["city", "City", "All cities"]] as const;

export interface DirectoryFiltersProps {
  filters: DirectoryFilters;
  choices: Record<"industry" | "stage" | "city", string[]>;
  onChange: (next: DirectoryFilters) => void;
  resultCount: number;
  totalCount: number;
}

export function DirectoryFiltersBar({ filters, choices, onChange, resultCount, totalCount }: DirectoryFiltersProps) {
  const isFiltered = Object.values(filters).some(Boolean);
  // A list with one entry is no choice.
  const selects = SELECTS.filter(([key]) => choices[key].length > 1 || filters[key]);
  return (
    <div className="flex flex-col gap-4 rounded-3xl bg-brand-white p-5 ring-1 ring-brand-border sm:p-6">
      <div className="relative">
        <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-brand-muted" aria-hidden />
        <Label htmlFor="directory-search" className="sr-only">Search the directory</Label>
        <Input id="directory-search" type="search" value={filters.search} onChange={(event) => onChange({ ...filters, search: event.target.value })} placeholder="Search by name, startup, industry or city" className="h-11 pl-9" />
      </div>
      {selects.length ? (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {selects.map(([key, label, all]) => (
            <div key={key} className="flex min-w-0 flex-col gap-1.5">
              <Label htmlFor={`directory-${key}`} className="text-xs text-brand-muted">{label}</Label>
              <select id={`directory-${key}`} className={FIELD} value={filters[key]} onChange={(event) => onChange({ ...filters, [key]: event.target.value })}>
                <option value="">{all}</option>
                {choices[key].map((value) => <option key={value} value={value}>{value}</option>)}
              </select>
            </div>
          ))}
        </div>
      ) : null}
      <div className="flex min-h-9 flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-brand-muted" aria-live="polite">
          <span className="font-semibold text-brand-ink">{resultCount}</span> of {totalCount} founders and startups
        </p>
        {isFiltered ? <Button type="button" variant="outline" className="h-9 gap-1.5 px-3" onClick={() => onChange(emptyDirectoryFilters)}><X className="size-4" aria-hidden /> Clear filters</Button> : null}
      </div>
    </div>
  );
}
