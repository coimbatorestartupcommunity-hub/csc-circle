import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { cn } from "cn";
import { AdminPageHeader } from "@/components/admin/admin-page-header";
import { Button } from "@/components/ui/button";
import { ACTIVITY_GROUPS, loadActivity, type ActivityEntry, type ActivityGroup } from "@/lib/admin/activity";
import { requireAdminPagePermission } from "@/lib/admin/gate";

export const metadata = { title: "Activity Log" };

const PAGE_SIZE = 50;

function when(iso: string): string {
  return new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", hour12: true, timeZone: "Asia/Kolkata" }).replace(/[\u202f\u00a0]/g, " ");
}

export default async function ActivityLogPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const ctx = await requireAdminPagePermission("audit.read");
  const query = await searchParams;
  const group: ActivityGroup = ACTIVITY_GROUPS.find((g) => g.id === query.show)?.id ?? "all";
  const page = Math.min(1000, Math.max(1, Math.trunc(Number(query.page)) || 1));

  let result: { entries: ActivityEntry[]; total: number } | null = { entries: [], total: 0 };
  if (ctx.mode === "live") {
    result = await loadActivity({ group, page, pageSize: PAGE_SIZE }).catch((error) => {
      console.error("[activity] not loaded:", error instanceof Error ? error.message : "unknown error");
      return null;
    });
  }
  const pages = Math.max(1, Math.ceil((result?.total ?? 0) / PAGE_SIZE));
  const address = (to: { show?: ActivityGroup; page?: number }) => {
    const params = new URLSearchParams();
    const show = to.show ?? group;
    if (show !== "all") params.set("show", show);
    if (to.page && to.page > 1) params.set("page", String(to.page));
    return `/admin/audit-logs${params.size ? `?${params}` : ""}`;
  };

  return (
    <>
      <AdminPageHeader
        title="Activity Log"
        description="Who did what and when: downloads, access, settings, agreements, payments, events, members and website changes. Entries cannot be edited."
        isDemo={ctx.mode === "preview"}
      />

      <nav aria-label="Filter the activity" className="mb-5 flex flex-wrap gap-2">
        {ACTIVITY_GROUPS.map((g) => (
          <Link
            key={g.id}
            href={address({ show: g.id })}
            scroll={false}
            aria-current={g.id === group ? "page" : undefined}
            className={cn(
              "inline-flex h-9 items-center rounded-full px-4 text-sm font-medium transition-colors",
              g.id === group ? "bg-brand-ink text-brand-white" : "bg-white text-brand-secondary ring-1 ring-brand-border hover:text-brand-ink",
            )}
          >
            {g.label}
          </Link>
        ))}
      </nav>

      {result === null ? (
        <p role="alert" className="rounded-2xl border border-amber-200 bg-amber-50 p-5 text-sm text-amber-950">The activity log could not be loaded. Please reload the page.</p>
      ) : result.entries.length === 0 ? (
        <p className="rounded-2xl bg-white p-8 text-center text-sm text-brand-muted ring-1 ring-brand-border">Nothing recorded here yet.</p>
      ) : (
        <ul className="divide-y divide-brand-border/70 overflow-hidden rounded-2xl bg-white ring-1 ring-brand-border">
          {result.entries.map((entry) => (
            <li key={entry.id} className="grid gap-x-6 gap-y-1 px-4 py-3.5 sm:px-5 md:grid-cols-[11rem_minmax(0,12rem)_minmax(0,1fr)]">
              <time dateTime={entry.at} className="text-xs leading-6 text-brand-muted tabular-nums max-md:order-3">{when(entry.at)}</time>
              <p className="text-sm leading-6 font-semibold break-words text-brand-ink">{entry.who}</p>
              <div className="min-w-0">
                <p className="text-sm leading-6 break-words text-brand-ink">{entry.what}{entry.about ? <>: <span className="font-medium">{entry.about}</span></> : null}</p>
                {entry.details ? <p className="text-xs leading-5 break-words text-brand-muted">{entry.details}</p> : null}
              </div>
            </li>
          ))}
        </ul>
      )}

      {result && result.total > PAGE_SIZE ? (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 text-sm text-brand-secondary">
          <span>Page <strong className="text-brand-ink">{page}</strong> of <strong className="text-brand-ink">{pages}</strong>, {result.total} entries</span>
          <div className="flex gap-2">
            {page > 1 ? <Button variant="outline" render={<Link href={address({ page: page - 1 })} />} className="h-10 gap-2"><ChevronLeft className="size-4" aria-hidden />Newer</Button> : null}
            {page < pages ? <Button variant="outline" render={<Link href={address({ page: page + 1 })} />} className="h-10 gap-2">Older<ChevronRight className="size-4" aria-hidden /></Button> : null}
          </div>
        </div>
      ) : null}
    </>
  );
}
