import { AdminPageHeader } from "@/components/admin/admin-page-header";
import { ContentEditor } from "@/components/admin/content-editor";
import { requireAdminPagePermission } from "@/lib/admin/gate";
import { adminServices } from "@/lib/admin/services";
import { WEBSITE_TEXTS } from "@/lib/content/website-texts";
import { formatDateTime } from "@/lib/format";
import type { ContentBlock } from "@/types/admin";

export const metadata = { title: "Website Texts" };

/** The few texts of the website that administrators can change themselves. */
export default async function AdminWebsiteTextsPage() {
  const context = await requireAdminPagePermission("content.manage");
  return (
    <>
      <AdminPageHeader title="Website Texts" description="Change the announcement on the homepage and the texts on the About page." isDemo={context.mode === "preview"} />
      <WebsiteTexts isDemo={context.mode === "preview"} />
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
