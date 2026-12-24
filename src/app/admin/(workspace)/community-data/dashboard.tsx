"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ChevronLeft, ChevronRight, Search, X } from "lucide-react";
import { LinkIcon } from "@/components/admin/link-icon";
import { DownloadButton } from "@/components/admin/reserved";
import { StatCard } from "@/components/admin/stat-card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  allCurrentStages,
  industrySectors,
  memberCategories,
  supportNeededOptions,
  type CommunityDataFilter,
} from "@/lib/community-data/schema";
import type { CommunityDataSummary, CommunityMember, CommunityMemberPage } from "@/lib/community-data/service";
import { tidyName } from "@/lib/finance/attendees";
import { displayPhone } from "@/lib/phone/key";

const sortOptions = [
  { value: "newest", label: "Newest first" },
  { value: "oldest", label: "Oldest first" },
  { value: "name_asc", label: "Name A–Z" },
  { value: "name_desc", label: "Name Z–A" },
] as const;

/** The filters as an address, so the list, the page of one person and the downloads all show the same selection. */
function queryString(filter: CommunityDataFilter, overrides: Partial<CommunityDataFilter> = {}): URLSearchParams {
  const next = { ...filter, ...overrides };
  const params = new URLSearchParams();
  for (const key of ["category", "search", "city", "industry", "stage", "support", "from", "to"] as const) {
    const value = next[key]?.trim();
    if (value) params.set(key, value);
  }
  if (next.sort !== "newest") params.set("sort", next.sort);
  if (next.page > 1) params.set("page", String(next.page));
  if (next.pageSize !== 25) params.set("pageSize", String(next.pageSize));
  return params;
}

function submitted(value: string): string {
  return new Date(value).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" });
}

const industryOf = (row: CommunityMember) => (row.industry_sector === "Other" && row.industry_other?.trim() ? row.industry_other.trim() : row.industry_sector) || "Not given";
const cityOf = (row: CommunityMember) => tidyName(row.city ?? "");
const phoneOf = (row: CommunityMember) => displayPhone(row.contact_number) || row.contact_number;

const CATEGORY_CHIP = "inline-flex rounded-full bg-brand-purple/50 px-2.5 py-1 text-xs font-medium whitespace-nowrap text-brand-ink";
const selectClass = "h-10 w-full min-w-0 rounded-lg border border-brand-border bg-white px-3 text-sm text-brand-ink focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/50";

/** One person on a phone: the most important answers, and the whole card opens the full page. */
function MemberCard({ row, href }: { row: CommunityMember; href: string }) {
  return (
    <Link href={href} className="flex min-w-0 flex-col gap-2 rounded-2xl border border-brand-border bg-white p-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-accent">
      <span className="flex"><span className={CATEGORY_CHIP}>{row.member_category}</span></span>
      <span className="text-base leading-6 font-bold break-words text-brand-ink">{tidyName(row.full_name)}</span>
      <span className="text-sm leading-5 font-medium break-words text-brand-ink">{row.business_or_idea_name}</span>
      <span className="text-sm leading-5 break-words text-brand-secondary">{[industryOf(row), row.current_stage, cityOf(row)].filter(Boolean).join(" · ")}</span>
      <span className="text-sm leading-5 break-all text-brand-secondary">{phoneOf(row)}<br />{row.email}</span>
      <span className="mt-1 flex items-center justify-between gap-2 border-t border-brand-border/70 pt-3 text-xs text-brand-muted">
        <span>{submitted(row.created_at)}</span>
        <span className="inline-flex items-center gap-1 text-sm font-semibold text-brand-ink">Open all answers<LinkIcon className="size-4"><ChevronRight className="size-4" aria-hidden /></LinkIcon></span>
      </span>
    </Link>
  );
}

export function CommunityDataDashboard({
  initialFilter,
  page,
  summary,
  canExport,
}: {
  initialFilter: CommunityDataFilter;
  page: CommunityMemberPage;
  summary: CommunityDataSummary;
  canExport: boolean;
}) {
  const router = useRouter();
  const [category, setCategory] = useState(initialFilter.category ?? "");
  const [search, setSearch] = useState(initialFilter.search ?? "");
  const [city, setCity] = useState(initialFilter.city ?? "");
  const [industry, setIndustry] = useState(initialFilter.industry ?? "");
  const [stage, setStage] = useState(initialFilter.stage ?? "");
  const [support, setSupport] = useState(initialFilter.support ?? "");
  const [from, setFrom] = useState(initialFilter.from ?? "");
  const [to, setTo] = useState(initialFilter.to ?? "");
  const [sort, setSort] = useState(initialFilter.sort);
  const [pageSize, setPageSize] = useState(initialFilter.pageSize);
  const totalPages = Math.max(1, Math.ceil(page.total / page.pageSize));

  const withFilters = (path: string, params: URLSearchParams) => `${path}${params.size ? `?${params}` : ""}`;
  const hrefOf = (row: CommunityMember) => withFilters(`/admin/community-data/${row.id}`, queryString(initialFilter));
  const exportHref = (format: "csv" | "pdf") => {
    const params = queryString(initialFilter, { page: 1, pageSize: 25 });
    params.set("format", format);
    return `/api/admin/community-data/export?${params}`;
  };

  function navigate(overrides: Partial<CommunityDataFilter>) {
    router.push(withFilters("/admin/community-data", queryString(initialFilter, overrides)));
  }

  function applyFilters(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    navigate({
      category: category ? category as CommunityDataFilter["category"] : undefined,
      search: search.trim() || undefined,
      city: city.trim() || undefined,
      industry: industry ? industry as CommunityDataFilter["industry"] : undefined,
      stage: stage ? stage as CommunityDataFilter["stage"] : undefined,
      support: support ? support as CommunityDataFilter["support"] : undefined,
      from: from || undefined,
      to: to || undefined,
      sort,
      pageSize,
      page: 1,
    });
  }

  function clearFilters() {
    setCategory("");
    setSearch("");
    setCity("");
    setIndustry("");
    setStage("");
    setSupport("");
    setFrom("");
    setTo("");
    setSort("newest");
    setPageSize(25);
    router.push("/admin/community-data");
  }

  return (
    <section className="space-y-5">
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <StatCard label="All Answers" value={summary.total} />
        <StatCard label="Startup Founders" value={summary.startupFounder} />
        <StatCard label="Idea Stage" value={summary.ideaStage} />
        <StatCard label="Established Businesses" value={summary.establishedBusiness} />
      </div>

      <form onSubmit={applyFilters} className="rounded-2xl border border-brand-border bg-white p-4 shadow-sm">
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
          <div className="space-y-1.5 md:col-span-2">
            <Label htmlFor="community-search">Search</Label>
            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-brand-muted" aria-hidden />
              <Input id="community-search" value={search} onChange={(event) => setSearch(event.target.value)} maxLength={120} placeholder="Search by name, email, business, or city..." className="h-10 pr-9 pl-9" />
              {search ? <button type="button" onClick={() => setSearch("")} aria-label="Clear search" className="absolute top-1/2 right-2 flex size-7 -translate-y-1/2 items-center justify-center rounded-md text-brand-muted hover:bg-brand-cloud"><X className="size-4" /></button> : null}
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="community-category">Category</Label>
            <select id="community-category" value={category} onChange={(event) => setCategory(event.target.value)} className={selectClass}>
              <option value="">All Members</option>
              {memberCategories.map((value) => <option key={value} value={value}>{value}</option>)}
            </select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="community-city">City</Label>
            <Input id="community-city" value={city} onChange={(event) => setCity(event.target.value)} maxLength={120} placeholder="Filter by city..." className="h-10" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="community-industry">Industry</Label>
            <select id="community-industry" value={industry} onChange={(event) => setIndustry(event.target.value)} className={selectClass}>
              <option value="">All Industries</option>
              {industrySectors.map((value) => <option key={value} value={value}>{value}</option>)}
            </select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="community-stage">Stage</Label>
            <select id="community-stage" value={stage} onChange={(event) => setStage(event.target.value)} className={selectClass}>
              <option value="">All Stages</option>
              {allCurrentStages.map((value) => <option key={value} value={value}>{value}</option>)}
            </select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="community-support">Support Needed</Label>
            <select id="community-support" value={support} onChange={(event) => setSupport(event.target.value)} className={selectClass}>
              <option value="">Any Support</option>
              {supportNeededOptions.map((value) => <option key={value} value={value}>{value}</option>)}
            </select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="community-sort">Sort</Label>
            <select id="community-sort" value={sort} onChange={(event) => setSort(event.target.value as CommunityDataFilter["sort"])} className={selectClass}>
              {sortOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
            </select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="community-from">Submitted From</Label>
            <Input id="community-from" type="date" value={from} onChange={(event) => setFrom(event.target.value)} className="h-10" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="community-to">Submitted To</Label>
            <Input id="community-to" type="date" value={to} onChange={(event) => setTo(event.target.value)} className="h-10" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="community-page-size">Per page</Label>
            <select id="community-page-size" value={pageSize} onChange={(event) => setPageSize(Number(event.target.value) as 10 | 25 | 50)} className={selectClass}>
              {[10, 25, 50].map((value) => <option key={value} value={value}>{value}</option>)}
            </select>
          </div>
          <div className="flex flex-wrap items-end gap-2 md:col-span-2 xl:col-span-1">
            <Button type="submit" className="h-10 flex-1 px-4 xl:flex-none">Apply</Button>
            <Button type="button" variant="outline" onClick={clearFilters} className="h-10 flex-1 px-4 xl:flex-none">Clear</Button>
          </div>
        </div>
      </form>

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-sm text-brand-secondary"><span className="font-semibold text-brand-ink">{page.total}</span> {page.total === 1 ? "answer matches" : "answers match"} these filters</p>
        {canExport ? (
          <div className="grid grid-cols-2 gap-2 sm:flex">
            <DownloadButton href={exportHref("pdf")} what="Downloading the community data" className="h-10 gap-2">Download PDF</DownloadButton>
            <DownloadButton href={exportHref("csv")} what="Downloading the community data" className="h-10 gap-2">Download CSV</DownloadButton>
          </div>
        ) : null}
      </div>

      {page.rows.length === 0 ? (
        <p className="rounded-2xl border border-brand-border bg-white px-4 py-14 text-center text-sm text-brand-muted">No answers match these filters.</p>
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-2 min-[1400px]:hidden">
            {page.rows.map((row) => <MemberCard key={row.id} row={row} href={hrefOf(row)} />)}
          </div>
          <div className="hidden overflow-hidden rounded-2xl border border-brand-border bg-white min-[1400px]:block">
            <table className="w-full table-fixed border-collapse text-left text-sm">
              <caption className="sr-only">Answers to the member survey</caption>
              <thead className="bg-brand-cloud text-brand-secondary">
                <tr>
                  {([["Name and Business", "w-[22%]"], ["Category", "w-[15%]"], ["Industry and Stage", "w-[18%]"], ["City", "w-[11%]"], ["Contact", "w-[22%]"], ["Submitted", "w-[12%]"]] as const).map(([label, width]) => (
                    <th key={label} scope="col" className={`border-b border-brand-border px-3 py-3 font-semibold first:pl-4 ${width}`}>{label}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {page.rows.map((row) => (
                  <tr key={row.id} className="relative border-b border-brand-border/70 align-top last:border-0 hover:bg-brand-cloud/50">
                    <td className="px-3 py-3.5 first:pl-4">
                      <Link href={hrefOf(row)} className="font-semibold break-words text-brand-ink underline-offset-4 after:absolute after:inset-0 hover:underline focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-brand-accent">{tidyName(row.full_name)}<LinkIcon className="ml-2 inline size-3.5" /></Link>
                      <span className="block leading-5 break-words text-brand-secondary">{row.business_or_idea_name}</span>
                    </td>
                    <td className="px-3 py-3.5 first:pl-4"><span className={CATEGORY_CHIP}>{row.member_category}</span></td>
                    <td className="px-3 py-3.5 first:pl-4 leading-5 break-words text-brand-ink">{industryOf(row)}<span className="block text-brand-secondary">{row.current_stage || "Not given"}</span></td>
                    <td className="px-3 py-3.5 first:pl-4 leading-5 break-words text-brand-ink">{cityOf(row) || "Not given"}</td>
                    <td className="px-3 py-3.5 first:pl-4 leading-5 text-brand-ink">{phoneOf(row)}<span className="block break-all text-brand-secondary">{row.email}</span></td>
                    <td className="px-3 py-3.5 first:pl-4 leading-5 text-brand-secondary"><span className="flex items-center justify-between gap-1 whitespace-nowrap">{submitted(row.created_at)}<ChevronRight className="size-4 shrink-0" aria-hidden /></span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      {totalPages > 1 ? (
        <div className="flex flex-col gap-3 text-sm text-brand-secondary sm:flex-row sm:items-center sm:justify-between">
          <span>Page <strong className="text-brand-ink">{page.page}</strong> of <strong className="text-brand-ink">{totalPages}</strong></span>
          <div className="flex gap-2">
            <Button type="button" variant="outline" disabled={page.page <= 1} onClick={() => navigate({ page: page.page - 1 })} className="h-10 flex-1 gap-2 sm:flex-none"><ChevronLeft className="size-4" aria-hidden />Previous</Button>
            <Button type="button" variant="outline" disabled={page.page >= totalPages} onClick={() => navigate({ page: page.page + 1 })} className="h-10 flex-1 gap-2 sm:flex-none">Next<ChevronRight className="size-4" aria-hidden /></Button>
          </div>
        </div>
      ) : null}

      <p className="text-sm leading-6 text-brand-muted">These are private contact details. Use them only for community work, and delete downloaded files when they are no longer needed. Every download appears in the Activity Log.</p>
    </section>
  );
}
