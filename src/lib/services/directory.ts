/** Search and filters of the Founder Directory: published startups and people of the member survey in one list. */

import type { DirectoryPerson } from "@/lib/directory/types";
import { collaborationLabels, industryLabel } from "@/lib/content/taxonomy";
import type { Startup } from "@/types";

export type DirectoryEntry = { kind: "startup"; startup: Startup } | { kind: "person"; person: DirectoryPerson };
export interface DirectoryFilters { search: string; industry: string; stage: string; city: string }
export const emptyDirectoryFilters: DirectoryFilters = { search: "", industry: "", stage: "", city: "" };

interface Facts { industry: string; stage: string; city: string; words: string }

const tidy = (value: string | null | undefined) => (value ?? "").trim();
const factsOf = (entry: DirectoryEntry): Facts => {
  if (entry.kind === "person") {
    const { person } = entry;
    return {
      industry: tidy(person.industry), stage: tidy(person.stage), city: tidy(person.city),
      words: [person.name, person.role, person.business, person.industry, person.stage, person.city, person.about].filter(Boolean).join(" "),
    };
  }
  const { startup } = entry;
  const industry = tidy(industryLabel(startup.industry));
  return {
    industry, stage: tidy(startup.stage), city: tidy(startup.city),
    words: [startup.name, startup.tagline, startup.description, startup.founder.name, industry, startup.stage, startup.city, ...startup.collaboration.map((one) => collaborationLabels[one])].filter(Boolean).join(" "),
  };
};

export const entryKey = (entry: DirectoryEntry) => (entry.kind === "startup" ? entry.startup.id : entry.person.id);
const same = (one: string, other: string) => one.toLowerCase() === other.toLowerCase();

export function filterDirectory(entries: DirectoryEntry[], filters: DirectoryFilters): DirectoryEntry[] {
  const words = filters.search.toLowerCase().split(/\s+/).filter(Boolean);
  return entries.filter((entry) => {
    const facts = factsOf(entry);
    const text = facts.words.toLowerCase();
    return words.every((word) => text.includes(word))
      && (["industry", "stage", "city"] as const).every((key) => !filters[key] || same(facts[key], filters[key]));
  });
}

/** Only what at least one card shows, so that no choice leads to an empty list. */
export function directoryChoices(entries: DirectoryEntry[]): Record<"industry" | "stage" | "city", string[]> {
  const facts = entries.map(factsOf);
  const values = (key: "industry" | "stage" | "city") =>
    [...new Map(facts.map((one) => one[key]).filter(Boolean).map((value) => [value.toLowerCase(), value])).values()].sort((a, b) => a.localeCompare(b));
  return { industry: values("industry"), stage: values("stage"), city: values("city") };
}
