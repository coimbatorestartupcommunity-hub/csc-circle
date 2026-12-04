import { AdminPageHeader } from "@/components/admin/admin-page-header";
import { requireAdminPagePermission, can } from "@/lib/admin/gate";
import { adminServices } from "@/lib/admin/services";
import { AdminPaymentsClient } from "@/components/admin/payments/admin-payments-client";
import { ReconciliationHealthPanel } from "@/components/admin/payments/reconciliation-health-panel";
import { EventFinancePanel, type FinancePanelEvent } from "@/components/admin/payments/event-finance-panel";
import { createAdminClient } from "@/lib/supabase/admin";
import { loadEventFinance } from "@/lib/finance/event-report";
import { isRazorpayConfigured, isWebhookSecretConfigured } from "@/lib/payments/razorpay";
import { formatRupees } from "@/lib/finance/event-finance";
import { CheckoutSelfTestButton } from "@/components/admin/payments/checkout-selftest-button";
import { CheckCircle2, Clock, RefreshCw, ShieldCheck, Webhook } from "lucide-react";

export const metadata = { title: "Payments" };
// This page reads the signed-in admin session, so it is rendered per request and always shows fresh payments.

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type LooseClient = { from: (table: string) => any };

/** Events collected through the platform checkout, with their money ledger. A failure here never hides the payment table. */
async function loadFinanceEvents(): Promise<FinancePanelEvent[]> {
  try {
    const db = createAdminClient() as unknown as LooseClient;
    const { data: events } = await db
      .from("events")
      .select("id,title,starts_at,settings")
      .eq("admission", "paid")
      .order("starts_at", { ascending: false })
      .limit(20);
    const checkoutEvents = ((events ?? []) as { id: string; settings: Record<string, unknown> | null }[])
      .filter((e) => e.settings?.paymentGateway === "razorpay");
    const loaded = await Promise.all(
      checkoutEvents.map((e) => loadEventFinance(e.id).catch((err) => {
        console.error("[admin/payments] finance load failed:", err);
        return null;
      })),
    );
    return loaded
      .filter((f): f is NonNullable<typeof f> => f !== null)
      .map((f) => ({
        id: f.event.id,
        title: f.event.title,
        startsAt: f.event.startsAt,
        paymentCount: f.paymentCount,
        attendeeCount: f.attendeeCount,
        feesComplete: f.feesComplete,
        warnings: f.warnings,
        summary: {
          grossPaise: f.summary.grossPaise,
          refundedPaise: f.summary.refundedPaise,
          collectedPaise: f.summary.collectedPaise,
          gatewayFeePaise: f.summary.gatewayFeePaise,
          expensesPaise: f.summary.expensesPaise,
          netPaise: f.summary.netPaise,
          partners: f.summary.partners.map((p) => ({ key: p.key, name: p.name, sharePaise: p.sharePaise, advancedPaise: p.advancedPaise, payoutPaise: p.payoutPaise })),
        },
        expenses: f.expenses.map((x) => ({ id: x.id, description: x.description, category: x.category, amountPaise: x.amountPaise, paidBy: x.paidBy, incurredOn: x.incurredOn, hasReceipt: Boolean(x.receiptPath) })),
      }));
  } catch (err) {
    console.error("[admin/payments] finance panel unavailable:", err);
    return [];
  }
}

async function lastWebhookAt(): Promise<string | null> {
  try {
    const db = createAdminClient() as unknown as LooseClient;
    const { data } = await db.from("razorpay_webhook_events").select("created_at").order("created_at", { ascending: false }).limit(1).maybeSingle();
    return (data as { created_at?: string } | null)?.created_at ?? null;
  } catch {
    return null;
  }
}

function formatWhen(iso: string | null | undefined): string {
  if (!iso) return "None yet";
  return new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata" }).format(new Date(iso)) + " IST";
}

export default async function AdminPaymentsPage() {
  const ctx = await requireAdminPagePermission("payments.verify");
  const [res, workerRes, healthRes, financeEvents, webhookAt] = await Promise.all([
    adminServices.listPayments(),
    adminServices.getPaymentWorkerStatus(),
    adminServices.getReconciliationHealth(),
    loadFinanceEvents(),
    lastWebhookAt(),
  ]);

  const rows = res.ok ? res.data : [];
  const worker = workerRes.ok
    ? workerRes.data
    : { status: "idle", lastSyncMessageCount: 0, lastSyncMatchedCount: 0 };
  const health = healthRes.ok
    ? healthRes.data
    : {
        pendingOrders: 0,
        processingOrders: 0,
        reconciledOrders: 0,
        authenticatedEvidence: 0,
        unmatchedEvidence: 0,
        ambiguousEvidence: 0,
        recentFailures: [],
        workerStatus: "idle",
      };

  const canVerify = can(ctx, "payments.verify") || can(ctx, "registrations.approve");

  const checkoutRows = rows.filter((r) => r.gateway === "razorpay");
  const confirmed = checkoutRows.filter((r) => r.status === "verified" || r.status === "reconciled");
  const confirmedPaise = Math.round(confirmed.reduce((sum, r) => sum + r.amount * 100, 0));
  const awaiting = checkoutRows.filter((r) => r.status === "pending_verification").length;
  const checkoutReady = isRazorpayConfigured() && isWebhookSecretConfigured();

  return (
    <>
      <AdminPageHeader
        title="Payments"
        description="Confirmed ticket payments from the CSC Circle platform checkout, the event revenue split and expenses, and the audit trail behind every payment."
        isDemo={ctx.mode === "preview"}
      />

      {/* Platform checkout overview */}
      <div className="mb-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-sm">
          <div className="flex items-center gap-2 text-slate-500 text-xs font-medium">
            <ShieldCheck className="size-4 text-teal-600" />
            <span>Platform Checkout</span>
          </div>
          <p className={`mt-2 font-semibold text-sm ${checkoutReady ? "text-emerald-700" : "text-rose-700"}`}>
            {checkoutReady ? "Live and verified" : "Not fully configured"}
          </p>
          <p className="text-[11px] text-slate-400 mt-0.5">
            {checkoutReady ? "Payments are re-checked server-side before a pass is issued." : "A payment key or the webhook secret is missing in this environment."}
          </p>
          {canVerify ? <CheckoutSelfTestButton /> : null}
        </div>

        <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-sm">
          <div className="flex items-center gap-2 text-slate-500 text-xs font-medium">
            <CheckCircle2 className="size-4 text-teal-600" />
            <span>Confirmed Payments</span>
          </div>
          <p className="mt-2 font-semibold text-slate-900 text-sm">{confirmed.length} · {formatRupees(confirmedPaise)}</p>
          <p className="text-[11px] text-slate-400 mt-0.5">{awaiting > 0 ? `${awaiting} awaiting payment` : "No payments awaiting"}</p>
        </div>

        <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-sm">
          <div className="flex items-center gap-2 text-slate-500 text-xs font-medium">
            <Webhook className="size-4 text-teal-600" />
            <span>Last Payment Notification</span>
          </div>
          <p className="mt-2 font-semibold text-slate-900 text-sm">{formatWhen(webhookAt)}</p>
          <p className="text-[11px] text-slate-400 mt-0.5">Signed notifications from the payment provider.</p>
        </div>

        <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-sm">
          <div className="flex items-center gap-2 text-slate-500 text-xs font-medium">
            <RefreshCw className="size-4 text-teal-600" />
            <span>Safety-Net Reconciliation</span>
          </div>
          <div className="mt-2 flex items-center gap-2">
            <span className={`inline-block size-2 rounded-full ${worker.status === "running" ? "bg-amber-500 animate-pulse" : worker.status === "error" ? "bg-rose-500" : "bg-emerald-500"}`} />
            <p className="font-semibold text-slate-900 text-sm capitalize">{worker.status || "Idle"}</p>
          </div>
          <p className="text-[11px] text-slate-400 mt-0.5 flex items-center gap-1">
            <Clock className="size-3" />
            {worker.lastSyncCompletedAt ? `Last run ${formatWhen(worker.lastSyncCompletedAt)}` : "Runs daily to catch any missed payment"}
          </p>
        </div>
      </div>

      {/* Event money ledger and equal revenue split */}
      <EventFinancePanel events={financeEvents} canEdit={canVerify} />

      {/* Reconciliation health for legacy bank-alert (UPI) payments */}
      <ReconciliationHealthPanel initial={health} />

      {/* Every order, with its audit timeline */}
      <AdminPaymentsClient initialRows={rows} canVerify={canVerify} />
    </>
  );
}
