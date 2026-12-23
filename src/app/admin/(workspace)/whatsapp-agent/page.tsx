import Link from "next/link";
import { AdminPageHeader } from "@/components/admin/admin-page-header";
import { requireAdminPagePermission } from "@/lib/admin/gate";
import { createAdminClient } from "@/lib/supabase/admin";
import { LiveVerificationTool } from "@/components/admin/whatsapp/live-verification-tool";
import { WhatsAppLockControl } from "@/components/admin/whatsapp/whatsapp-lock-control";
import { WhatsAppOutboxActivities } from "@/components/admin/whatsapp-outbox-activities";
import { WHATSAPP_SENDING_ENABLED } from "@/lib/whatsapp/sending";
import { getWhatsAppLockConfig } from "@/lib/services/system-settings";
import {
  Activity,
  Radio,
  Bot,
  BookOpen,
  ArrowRight,
  ShieldCheck,
  CheckCircle2,
  Clock,
  AlertTriangle,
  Send,
} from "lucide-react";

export const metadata = { title: "WhatsApp Agent" };

type OutboxStatus = { status: string; message_type: string | null; openwa_message_id: string | null };

/** The database returns at most 1,000 rows per request, so the totals are read page by page. */
async function loadAllOutboxStatuses(admin: ReturnType<typeof createAdminClient>): Promise<OutboxStatus[]> {
  const pageSize = 1000;
  const rows: OutboxStatus[] = [];
  for (;;) {
    const { data, error } = await admin
      .from("whatsapp_message_outbox")
      .select("status, message_type, openwa_message_id")
      .order("id")
      .range(rows.length, rows.length + pageSize - 1);
    if (error) console.error("[admin/whatsapp-agent] message totals could not be read:", error.message);
    if (!data?.length) return rows;
    rows.push(...data);
    if (data.length < pageSize) return rows;
  }
}

export default async function WhatsAppAgentDashboardPage() {
  const ctx = await requireAdminPagePermission("members.read");
  const admin = createAdminClient();

  // Parallel fetches for live dashboard metrics
  const [
    outboxRows,
    recentOutboxRes,
    knowledgeCountRes,
    ticketsRes,
    whatsappLockConfig,
  ] = await Promise.all([
    loadAllOutboxStatuses(admin),
    admin
      .from("whatsapp_message_outbox")
      .select("id, recipient_phone, message_type, status, openwa_message_id, created_at, sent_at, last_error_message")
      .order("created_at", { ascending: false })
      .limit(100),
    admin
      .from("csc_agent_knowledge_documents")
      .select("id", { count: "exact", head: true })
      .eq("is_published", true),
    admin
      .from("csc_agent_support_tickets")
      .select("id, ticket_number, sender_phone, subject, status, priority, created_at")
      .order("created_at", { ascending: false })
      .limit(5),
    getWhatsAppLockConfig(),
  ]);

  // Messages we received and saved sign-in codes share this table but are not sent messages.
  const isSentMessage = (m: { message_type: string | null; openwa_message_id: string | null }) =>
    m.message_type !== "inbound_user_message" && m.message_type !== "auth_security_code" && !(m.message_type === "phone_login_otp" && !m.openwa_message_id);
  const allOutbox = outboxRows.filter(isSentMessage);
  const sentCount = allOutbox.filter((m) => m.status === "accepted_by_gateway" || m.status === "delivered").length;
  const pendingCount = allOutbox.filter((m) => ["pending", "queued", "processing"].includes(m.status)).length;
  const failedCount = allOutbox.filter((m) => m.status === "failed").length;

  const recentOutbox = (recentOutboxRes.data || []).filter(isSentMessage);
  const knowledgeCount = knowledgeCountRes.count ?? 0;
  const supportTickets = ticketsRes.data || [];

  return (
    <div className="space-y-8 pb-12">
      <AdminPageHeader
        title="WhatsApp Agent"
        description="Message history, support requests and the knowledge base for the WhatsApp agent."
        isDemo={ctx.mode === "preview"}
      />

      <div className="flex items-start gap-3 rounded-xl border border-zinc-200 bg-white p-4 shadow-sm dark:border-zinc-800 dark:bg-zinc-900">
        <Radio className={`mt-0.5 size-5 shrink-0 ${WHATSAPP_SENDING_ENABLED ? "text-emerald-600" : "text-zinc-400"}`} aria-hidden="true" />
        <div>
          <p className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
            WhatsApp messages: {WHATSAPP_SENDING_ENABLED ? "On" : "Off"} · +1 555-823-1801
          </p>
          <p className="mt-0.5 text-xs text-zinc-500">
            {WHATSAPP_SENDING_ENABLED
              ? whatsappLockConfig.locked
                ? "Connected, and paused until the time shown below."
                : "Automatic messages and replies are being sent."
              : "WhatsApp is not connected yet, so automatic messages and the assistant do not send anything."}
          </p>
        </div>
      </div>

      {/* Operational Maintenance Lock Control */}
      <WhatsAppLockControl initialConfig={whatsappLockConfig} />

      {/* Metrics Row */}
      <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-4">
        <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-5 shadow-sm">
          <p className="text-xs font-medium text-zinc-500 uppercase tracking-wider">Messages Sent</p>
          <p className="mt-2 text-3xl font-bold tracking-tight text-emerald-600 dark:text-emerald-400">
            {sentCount}
          </p>
          <span className="text-xs text-zinc-500 mt-1 block">{failedCount} failed</span>
        </div>

        <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-5 shadow-sm">
          <p className="text-xs font-medium text-zinc-500 uppercase tracking-wider">Waiting</p>
          <p className="mt-2 text-3xl font-bold tracking-tight text-amber-600 dark:text-amber-400">
            {pendingCount}
          </p>
          <span className="text-xs text-zinc-500 mt-1 block">Not sent yet</span>
        </div>

        <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-5 shadow-sm">
          <p className="text-xs font-medium text-zinc-500 uppercase tracking-wider">Knowledge Base Docs</p>
          <p className="mt-2 text-3xl font-bold tracking-tight text-blue-600 dark:text-blue-400">
            {knowledgeCount}
          </p>
          <Link
            href="/admin/whatsapp-agent/knowledge"
            className="text-xs font-medium text-blue-600 hover:underline mt-1 inline-flex items-center gap-1"
          >
            <span>Manage documents</span>
            <ArrowRight className="size-3" />
          </Link>
        </div>

        <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-5 shadow-sm">
          <p className="text-xs font-medium text-zinc-500 uppercase tracking-wider">Human Support Tickets</p>
          <p className="mt-2 text-3xl font-bold tracking-tight text-purple-600 dark:text-purple-400">
            {supportTickets.filter((t) => t.status === "open").length}
          </p>
          <span className="text-xs text-zinc-500 mt-1 block">Escalated via WhatsApp</span>
        </div>
      </div>

      {/* Interactive Live Verification Simulator */}
      <LiveVerificationTool />

      {/* Two Column: Recent Outbox Messages & Escalated Tickets */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Outbox Activity Log (2 cols) */}
        <div className="lg:col-span-2">
          <WhatsAppOutboxActivities initialOutbox={recentOutbox} />
        </div>

        {/* Support Tickets & Quick Links (1 col) */}
        <div className="space-y-6">
          <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-5 shadow-sm">
            <h3 className="text-base font-semibold text-zinc-900 dark:text-zinc-100">
              Escalated Support Requests
            </h3>
            <p className="text-xs text-zinc-500 mt-0.5 mb-4">
              Users requiring organizer follow-up.
            </p>

            <div className="space-y-3">
              {supportTickets.length === 0 ? (
                <p className="text-xs text-zinc-400 py-6 text-center">
                  No open support requests.
                </p>
              ) : (
                supportTickets.map((t) => (
                  <div
                    key={t.id}
                    className="p-3 rounded-lg border border-zinc-100 dark:border-zinc-800 bg-zinc-50/50 dark:bg-zinc-800/40"
                  >
                    <div className="flex justify-between items-center mb-1">
                      <span className="font-mono text-xs font-bold text-zinc-900 dark:text-zinc-100">
                        {t.ticket_number}
                      </span>
                      <span className="px-1.5 py-0.5 text-[10px] font-semibold rounded bg-amber-100 text-amber-800 capitalize">
                        {t.status}
                      </span>
                    </div>
                    <p className="text-xs text-zinc-600 dark:text-zinc-400 truncate">{t.subject}</p>
                    <p className="text-[10px] text-zinc-400 mt-1">From: +{t.sender_phone.replace(/\D/g, "")}</p>
                  </div>
                ))
              )}
            </div>
          </div>

          <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-gradient-to-br from-zinc-50 to-zinc-100 dark:from-zinc-900 dark:to-zinc-800 p-5 shadow-sm">
            <div className="flex items-center gap-3 mb-3">
              <div className="size-8 rounded-lg bg-brand-ink text-white flex items-center justify-center">
                <BookOpen className="size-4" />
              </div>
              <h4 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                Knowledge Base
              </h4>
            </div>
            <p className="text-xs text-zinc-600 dark:text-zinc-400 leading-relaxed mb-4">
              Published documents here are given to the assistant as extra facts when it answers.
            </p>
            <Link
              href="/admin/whatsapp-agent/knowledge"
              className="inline-flex items-center justify-center gap-2 w-full py-2.5 px-4 rounded-lg bg-zinc-900 hover:bg-zinc-800 text-white dark:bg-zinc-100 dark:text-zinc-900 text-xs font-semibold transition"
            >
              <span>Open the knowledge base</span>
              <ArrowRight className="size-3.5" />
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
