import Link from "next/link";
import { ArrowRight, BookOpen, Radio } from "lucide-react";
import { AdminPageHeader } from "@/components/admin/admin-page-header";
import { AutoRefresh } from "@/components/admin/auto-refresh";
import { LiveVerificationTool } from "@/components/admin/whatsapp/live-verification-tool";
import { MessageActivity } from "@/components/admin/whatsapp/message-activity";
import { SupportRequestsPanel } from "@/components/admin/whatsapp/support-requests-panel";
import { WhatsAppLockControl } from "@/components/admin/whatsapp/whatsapp-lock-control";
import { requireAdminPagePermission } from "@/lib/admin/gate";
import { loadSupportRequests, supportSender } from "@/lib/services/support-requests";
import { getWhatsAppLockConfig } from "@/lib/services/system-settings";
import { createAdminClient } from "@/lib/supabase/admin";
import { WHATSAPP_SENDING_ENABLED } from "@/lib/whatsapp/sending";

export const metadata = { title: "WhatsApp Agent" };

/** Saved sign-in codes share the message table, but a code without a WhatsApp message ID was never a message. */
const REAL_MESSAGE = "message_type.neq.phone_login_otp,openwa_message_id.not.is.null";

/** How many sent messages have one of these states. Null when the number could not be read. */
async function countSent(statuses: string[]): Promise<number | null> {
  const { count, error } = await createAdminClient()
    .from("whatsapp_message_outbox")
    .select("id", { count: "exact", head: true })
    .in("status", statuses)
    .not("message_type", "in", "(inbound_user_message,auth_security_code)")
    .or(REAL_MESSAGE);
  if (error) console.error("[admin/whatsapp-agent] a total could not be read:", error.message);
  return error ? null : (count ?? 0);
}

export default async function WhatsAppAgentPage() {
  const ctx = await requireAdminPagePermission("members.read");
  const admin = createAdminClient();
  const [sent, waiting, failed, recent, knowledge, support, lock] = await Promise.all([
    countSent(["accepted_by_gateway", "delivered"]),
    countSent(["pending", "queued", "processing"]),
    countSent(["failed"]),
    admin
      .from("whatsapp_message_outbox")
      .select("id, recipient_phone, message_type, status, created_at, sent_at, last_error_message")
      .neq("message_type", "auth_security_code")
      .or(REAL_MESSAGE)
      .order("created_at", { ascending: false })
      .limit(150),
    admin.from("csc_agent_knowledge_documents").select("id", { count: "exact", head: true }).eq("is_published", true),
    loadSupportRequests(),
    getWhatsAppLockConfig(),
  ]);
  if (recent.error) console.error("[admin/whatsapp-agent] the messages could not be read:", recent.error.message);
  const number = (value: number | null | undefined) => (value === null || value === undefined ? "–" : value.toLocaleString("en-IN"));

  return (
    <div className="space-y-8 pb-12">
      <AutoRefresh />
      <AdminPageHeader
        title="WhatsApp Agent"
        description="Messages, support requests and the knowledge base of the WhatsApp agent."
        isDemo={ctx.mode === "preview"}
      />

      <div className="flex items-start gap-3 rounded-xl border border-zinc-200 bg-white p-4 shadow-sm dark:border-zinc-800 dark:bg-zinc-900">
        <Radio className={`mt-0.5 size-5 shrink-0 ${WHATSAPP_SENDING_ENABLED ? "text-emerald-600" : "text-zinc-400"}`} aria-hidden="true" />
        <div>
          <p className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
            WhatsApp messages: {WHATSAPP_SENDING_ENABLED ? (lock.locked ? "Paused" : "On") : "Off"} · +1 555-823-1801
          </p>
          <p className="mt-0.5 text-xs text-zinc-500">
            {WHATSAPP_SENDING_ENABLED
              ? lock.locked
                ? "Connected, and paused until the time shown below."
                : "Automatic messages and replies are being sent."
              : "WhatsApp is not connected yet, so automatic messages and the assistant do not send anything."}
          </p>
        </div>
      </div>

      <WhatsAppLockControl initialConfig={lock} />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Metric label="Messages Sent" value={number(sent)} color="text-emerald-600 dark:text-emerald-400" note={`${number(failed)} failed`} />
        <Metric label="Waiting" value={number(waiting)} color="text-amber-600 dark:text-amber-400" note="Not sent yet" />
        <Metric label="Knowledge Base Documents" value={number(knowledge.error ? null : knowledge.count)} color="text-blue-600 dark:text-blue-400" note="Used by the assistant" />
        <Metric label="Open Support Requests" value={number(support?.openCount)} color="text-purple-600 dark:text-purple-400" note="Waiting for an organiser" />
      </div>

      <LiveVerificationTool />

      {/* On large screens both columns have the same height, and each list scrolls inside its own card. */}
      <div className="grid grid-cols-1 gap-6 lg:h-[680px] lg:grid-cols-3">
        <MessageActivity
          className="lg:col-span-2"
          failedToLoad={Boolean(recent.error)}
          items={(recent.data ?? []).map((m) => ({
            id: m.id,
            person: supportSender(m.recipient_phone),
            type: m.message_type,
            status: m.status,
            at: m.sent_at ?? m.created_at,
            reason: m.last_error_message,
          }))}
        />
        <div className="flex min-h-0 flex-col gap-6">
          <SupportRequestsPanel data={support} className="lg:flex-1" />
          <section aria-labelledby="knowledge-title" className="shrink-0 rounded-xl border border-zinc-200 bg-gradient-to-br from-zinc-50 to-zinc-100 p-5 shadow-sm dark:border-zinc-800 dark:from-zinc-900 dark:to-zinc-800">
            <div className="mb-3 flex items-center gap-3">
              <div className="flex size-8 items-center justify-center rounded-lg bg-brand-ink text-white">
                <BookOpen aria-hidden="true" className="size-4" />
              </div>
              <h3 id="knowledge-title" className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">Knowledge Base</h3>
            </div>
            <p className="mb-4 text-xs leading-relaxed text-zinc-600 dark:text-zinc-400">
              Published documents here are given to the assistant as extra facts when it answers.
            </p>
            <Link
              href="/admin/whatsapp-agent/knowledge"
              className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-zinc-900 px-4 py-2.5 text-xs font-semibold text-white transition hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-900"
            >
              Open the knowledge base <ArrowRight aria-hidden="true" className="size-3.5" />
            </Link>
          </section>
        </div>
      </div>
    </div>
  );
}

function Metric({ label, value, note, color }: { label: string; value: string; note: string; color: string }) {
  return (
    <div className="rounded-xl border border-zinc-200 bg-white p-5 shadow-sm dark:border-zinc-800 dark:bg-zinc-900">
      <p className="text-xs font-medium tracking-wider text-zinc-500 uppercase">{label}</p>
      <p className={`mt-2 text-3xl font-bold tracking-tight ${color}`}>{value}</p>
      <p className="mt-1 text-xs text-zinc-500">{note}</p>
    </div>
  );
}
