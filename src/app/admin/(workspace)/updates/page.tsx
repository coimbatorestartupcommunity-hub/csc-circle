import Link from "next/link";
import { ExternalLink } from "lucide-react";
import { AdminPageHeader } from "@/components/admin/admin-page-header";
import { DataTable, type Column, type Facet } from "@/components/admin/data-table";
import { CompleteContentButton } from "@/components/admin/complete-content-button";
import { DeleteContentButton } from "@/components/admin/delete-content-button";
import { ContentEditor } from "@/components/admin/content-editor";
import { PageTabs } from "@/components/admin/page-tabs";
import { CtaLink } from "@/components/common/cta-link";
import { requireAdminPagePermission, type AdminContext } from "@/lib/admin/gate";
import { listCommunityUpdatesAdmin } from "@/lib/admin/cms";
import { adminServices } from "@/lib/admin/services";
import { WEBSITE_TEXTS } from "@/lib/content/website-texts";
import { formatDateTime } from "@/lib/format";
import type { ContentBlock } from "@/types/admin";

export const metadata = { title: "Updates & Highlights" };
type Row = { id: string; title: string; category: string; publicationStatus: string; featured: string; publishedAt: string; updatedAt: string };
const columns: Column[] = [
  { key: "title", header: "Update", sortable: true }, { key: "category", header: "Category", type: "badge" },
  { key: "publicationStatus", header: "Status", type: "statusPublication", sortable: true },
  { key: "featured", header: "Featured", type: "badge" }, { key: "publishedAt", header: "Published", type: "date", sortable: true },
  { key: "updatedAt", header: "Updated", type: "date", sortable: true },
];
const facets: Facet[] = [{ key: "publicationStatus", label: "Status", options: [{ label: "Published", value: "published" }, { label: "Draft", value: "draft" }, { label: "Archived", value: "archived" }] }];

/** The news and highlights on the website, and the few texts that administrators can change themselves. */
export default async function AdminUpdatesPage({ searchParams }: { searchParams: Promise<{ view?: string }> }) {
  const { view } = await searchParams;
  const context = await requireAdminPagePermission("content.manage");
  const active = view === "texts" ? "texts" : "updates";
  return (
    <>
      <AdminPageHeader
        title="Updates & Highlights"
        description={active === "texts"
          ? "Change the announcement on the homepage and the texts on the About page."
          : "News, event highlights and announcements. Drafts stay private until you publish them."}
        isDemo={context.mode === "preview"}
        action={active === "updates" ? <CtaLink href="/admin/updates/new" size="md">New update</CtaLink> : undefined}
      />
      <PageTabs
        label="Updates and website texts"
        active={active}
        tabs={[
          { id: "updates", label: "Updates & Highlights", href: "/admin/updates" },
          { id: "texts", label: "Website Texts", href: "/admin/updates?view=texts" },
        ]}
      />
      {active === "texts" ? <WebsiteTexts isDemo={context.mode === "preview"} /> : <Updates context={context} />}
    </>
  );
}

function textStatus(text: ContentBlock | undefined, unused: string): { label: string; live: boolean } {
  switch (text?.status) {
    case "published": return { label: text.visibleUntil ? `Live until ${formatDateTime(text.visibleUntil)}` : "Live", live: true };
    case "scheduled": return { label: `Appears on ${formatDateTime(text.visibleFrom ?? text.updatedAt)}`, live: false };
    case "draft": return { label: `Draft, not visible yet. ${unused}`, live: false };
    case "expired": return { label: `Ended on ${formatDateTime(text.visibleUntil ?? text.updatedAt)}. ${unused}`, live: false };
    default: return { label: unused, live: false };
  }
}

async function WebsiteTexts({ isDemo }: { isDemo: boolean }) {
  const res = await adminServices.listContent();
  if (!res.ok) return <p role="alert" className="rounded-2xl border border-red-200 bg-red-50 p-5 text-sm text-red-800">The website texts could not be loaded. Please reload the page.</p>;
  return (
    <>
      <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {WEBSITE_TEXTS.map((text) => {
          const status = textStatus(res.data.find((block) => block.key === text.key), text.unused);
          return (
            <li key={text.key} className="flex h-full flex-col gap-1 rounded-2xl border border-brand-border bg-white p-4">
              <span className="text-sm font-bold text-brand-ink">{text.label}</span>
              <span className="text-xs text-brand-muted">{text.place}</span>
              <span className={`mt-auto pt-2 text-xs font-semibold ${status.live ? "text-emerald-700" : "text-brand-secondary"}`}>{status.label}</span>
            </li>
          );
        })}
      </ul>
      <ContentEditor isDemo={isDemo} initialContent={res.data} />
    </>
  );
}

async function Updates({ context }: { context: AdminContext }) {
  const updates = context.mode === "live" ? await listCommunityUpdatesAdmin() : [];
  const rows: Row[] = updates.map((update) => ({
    id: update.id,
    title: update.title,
    category: update.category,
    publicationStatus: update.completedAt ? "completed" : update.status,
    featured: update.featured ? "Yes" : "No",
    publishedAt: update.publishedAt ?? "",
    updatedAt: update.updatedAt ?? "",
  }));
  return (
    <>
      <DataTable
        rows={rows}
        columns={columns}
        facets={facets}
        searchKeys={["title", "category"]}
        rowHrefBase="/admin/updates"
        emptyMessage="No updates yet."
      />
      {updates.length > 0 ? (
        <div className="mt-6 flex flex-col gap-3">
          <h3 className="text-sm font-semibold text-brand-ink">Update Actions &amp; Lifecycle</h3>
          <div className="grid gap-3">
            {updates.map((update) => (
              <div
                key={update.id}
                className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 rounded-2xl border border-brand-border bg-white p-4 text-sm shadow-xs transition hover:shadow-sm"
              >
                <div className="flex flex-col gap-0.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-bold text-brand-ink">{update.title}</span>
                    <span className="rounded-full bg-brand-cloud px-2.5 py-0.5 text-xs font-semibold capitalize text-brand-secondary">
                      {update.completedAt ? "Completed" : update.status}
                    </span>
                  </div>
                  <span className="text-xs text-brand-muted">
                    {update.category} · {update.publishedAt ? new Date(update.publishedAt).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata" }) : "Unpublished"}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-2 pt-2 sm:pt-0">
                  <Link
                    href={`/admin/updates/${update.id}`}
                    className="h-9 min-h-9 inline-flex items-center justify-center gap-1 rounded-xl bg-brand-ink px-3 text-xs font-semibold text-white shadow-xs transition hover:bg-brand-ink/90"
                  >
                    Open
                  </Link>
                  <Link
                    href={`/admin/updates/${update.id}/edit`}
                    className="h-9 min-h-9 inline-flex items-center justify-center gap-1 rounded-xl border border-brand-border bg-white px-3 text-xs font-semibold text-brand-accent hover:bg-brand-cloud"
                  >
                    Edit
                  </Link>
                  {update.status === "published" && update.slug ? (
                    <Link
                      href={`/updates/${update.slug}`}
                      target="_blank"
                      className="h-9 min-h-9 inline-flex items-center justify-center gap-1 rounded-xl border border-brand-border bg-white px-2.5 text-xs text-brand-muted hover:text-brand-ink hover:underline"
                    >
                      Public <ExternalLink className="size-3" />
                    </Link>
                  ) : null}
                  <CompleteContentButton
                    kind="update"
                    id={update.id}
                    isCompleted={Boolean(update.completedAt)}
                  />
                  <DeleteContentButton
                    kind="update"
                    id={update.id}
                    slug={update.slug}
                    title={update.title}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>
      ) : null}
    </>
  );
}
