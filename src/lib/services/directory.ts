/** Search, filters and pages of the public startup directory. */

import type {
  DirectoryFilters,
  PaginatedResult,
  Startup,
} from "@/types";
import { industryLabel, collaborationLabels } from "@/lib/content/taxonomy";

function matchesSearch(startup: Startup, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  const haystack = [
    startup.name,
    startup.description,
    startup.founder.name,
    industryLabel(startup.industry),
    ...startup.collaboration.map((c) => collaborationLabels[c]),
  ]
    .join(" ")
    .toLowerCase();
  return haystack.includes(q);
}

/**
 * Filter + paginate an in-memory startup list against the active filters.
 * Pure and synchronous so it can run on the server or client.
 */
export function filterStartups(
  startups: Startup[],
  filters: DirectoryFilters,
  page = 1,
  pageSize = 24,
): PaginatedResult<Startup> {
  const filtered = startups.filter((startup) => {
    if (!matchesSearch(startup, filters.search)) return false;
    if (filters.industry !== "all" && startup.industry !== filters.industry) {
      return false;
    }
    if (
      filters.collaboration !== "all" &&
      !startup.collaboration.includes(filters.collaboration)
    ) {
      return false;
    }
    return true;
  });

  const start = (page - 1) * pageSize;
  const items = filtered.slice(start, start + pageSize);
  return {
    items,
    total: filtered.length,
    page,
    pageSize,
    hasMore: start + pageSize < filtered.length,
  };
}

export const emptyDirectoryFilters: DirectoryFilters = {
  search: "",
  industry: "all",
  collaboration: "all",
};
