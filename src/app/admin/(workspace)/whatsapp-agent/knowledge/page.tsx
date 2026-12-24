import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { AdminPageHeader } from "@/components/admin/admin-page-header";
import { AutoRefresh } from "@/components/admin/auto-refresh";
import { DeploymentStream } from "@/components/admin/whatsapp/deployment-stream";
import { SupportRequestsPanel } from "@/components/admin/whatsapp/support-requests-panel";
import { Button } from "@/components/ui/button";
import { requireAdminPagePermission } from "@/lib/admin/gate";
import { formatEventDate } from "@/lib/format";
import { loadSupportRequests } from "@/lib/services/support-requests";
import { createAdminClient } from "@/lib/supabase/admin";

export const metadata = { title: "Knowledge Base" };

export default async function WhatsAppAgentKnowledgePage() {
  const ctx = await requireAdminPagePermission("members.read");
  const admin = createAdminClient();
  const [documents, claims, support] = await Promise.all([
    admin
      .from("csc_agent_knowledge_documents")
      .select("id, category, title, content, is_published, updated_at")
      .order("is_published", { ascending: false })
      .order("category")
      .order("title")
      .limit(500),
    admin.from("membership_claims").select("id", { count: "exact", head: true }).in("status", ["claim_submitted", "pending_verification"]),
    loadSupportRequests(),
  ]);
  if (documents.error) console.error("[admin/knowledge] the documents could not be read:", documents.error.message);
  const rows = documents.data ?? [];
  const used = rows.filter((d) => d.is_published).length;
  const sha = process.env.VERCEL_GIT_COMMIT_SHA;
  const live = sha ? { sha, title: (process.env.VERCEL_GIT_COMMIT_MESSAGE ?? "").split("\n")[0] || "Current version" } : null;

  return (
    <div className="space-y-8 pb-12">
      <AutoRefresh />
      <AdminPageHeader
        title="Knowledge Base"
        description="The facts that the WhatsApp assistant uses, open support requests, and the newest versions of the website."
        isDemo={ctx.mode === "preview"}
        action={
          <Button variant="outline" render={<Link href="/admin/whatsapp-agent" />} className="gap-2">
            <ArrowLeft aria-hidden="true" className="size-4" /> WhatsApp Agent
          </Button>
        }
      />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Metric label="Documents in Use" value={documents.error ? "–" : String(used)} note={documents.error ? "Could not be loaded" : `${rows.length - used} more are switched off`} color="text-blue-600 dark:text-blue-400" />
        <Metric
          label="Claims Waiting"
          value={claims.error ? "–" : String(claims.count ?? 0)}
          note={claims.error ? "Could not be loaded" : "Membership claims to check"}
          href={ctx.permissions.has("members.approve") ? "/admin/membership-claims" : undefined}
          color="text-amber-600 dark:text-amber-400"
        />
        <Metric label="Open Support Requests" value={support ? String(support.openCount) : "–"} note={support ? "Waiting for an organiser" : "Could not be loaded"} color="text-purple-600 dark:text-purple-400" />
        <Metric label="Website Version" value={live ? live.sha.slice(0, 7) : "–"} note={live ? "Live now" : "Known only on the live website"} color="text-emerald-600 dark:text-emerald-400" />
      </div>

      <section aria-labelledby="documents-title" className="overflow-hidden rounded-xl border border-zinc-200 bg-white shadow-sm dark:border-zinc-800 dark:bg-zinc-900">
        <div className="border-b border-zinc-200 p-5 dark:border-zinc-800">
          <h3 id="documents-title" className="text-base font-semibold text-zinc-900 dark:text-zinc-100">Knowledge Documents ({rows.length})</h3>
          <p className="mt-0.5 text-xs text-zinc-500">
            For every question, the assistant gets the documents that fit best. Events, prices, notices and collaborations always come live from the website. Select a title to read the text.
          </p>
        </div>
        <div className="max-h-[520px] overflow-auto overscroll-contain">
          <table className="w-full border-collapse text-left">
            <thead className="sticky top-0 z-10 bg-zinc-50 text-[11px] font-semibold tracking-wider text-zinc-500 uppercase dark:bg-zinc-800">
              <tr>
                <th scope="col" className="px-5 py-3">Topic</th>
                <th scope="col" className="px-5 py-3">Document</th>
                <th scope="col" className="px-5 py-3">Status</th>
                <th scope="col" className="px-5 py-3">Last Changed</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800">
              {rows.length === 0 ? (
                <tr>
                  <td colSpan={4} className="px-5 py-8 text-center text-xs text-zinc-500">
                    {documents.error ? "The documents could not be loaded. Refresh the page to try again." : "There are no documents yet."}
                  </td>
                </tr>
              ) : (
                rows.map((doc) => (
                  <tr key={doc.id} className="align-top hover:bg-zinc-50/50 dark:hover:bg-zinc-800/30">
                    <td className="px-5 py-3.5 text-xs font-medium whitespace-nowrap text-zinc-500 capitalize">{doc.category}</td>
                    <td className="px-5 py-3.5 text-sm text-zinc-900 dark:text-zinc-100">
                      <details>
                        <summary className="cursor-pointer font-medium">{doc.title}</summary>
                        <p className="mt-2 max-w-3xl text-xs leading-relaxed whitespace-pre-line text-zinc-600 dark:text-zinc-400">{doc.content}</p>
                      </details>
                    </td>
                    <td className="px-5 py-3.5 text-xs font-medium whitespace-nowrap">
                      {doc.is_published ? <span className="text-emerald-700 dark:text-emerald-400">In use</span> : <span className="text-zinc-500">Switched off</span>}
                    </td>
                    <td className="px-5 py-3.5 text-xs whitespace-nowrap text-zinc-500">{formatEventDate(doc.updated_at)}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      <div className="grid grid-cols-1 gap-6 lg:h-[600px] lg:grid-cols-2">
        <SupportRequestsPanel data={support} />
        <DeploymentStream live={live} />
      </div>
    </div>
  );
}

function Metric({ label, value, note, color, href }: { label: string; value: string; note: string; color: string; href?: string }) {
  return (
    <div className="rounded-xl border border-zinc-200 bg-white p-5 shadow-sm dark:border-zinc-800 dark:bg-zinc-900">
      <p className="text-xs font-medium tracking-wider text-zinc-500 uppercase">{label}</p>
      <p className={`mt-2 text-3xl font-bold tracking-tight ${color}`}>{value}</p>
      <p className="mt-1 text-xs text-zinc-500">
        {href ? <Link href={href} className="underline underline-offset-2 hover:text-zinc-800 dark:hover:text-zinc-200">{note}</Link> : note}
      </p>
    </div>
  );
}
