import Link from "next/link";
import { AdminPageHeader } from "@/components/admin/admin-page-header";
import { Button } from "@/components/ui/button";
import { requireAdminPagePermission, can } from "@/lib/admin/gate";
import { adminServices } from "@/lib/admin/services";
import { AdminPaymentsClient } from "@/components/admin/payments/admin-payments-client";
import { EventFinancePanel } from "@/components/admin/payments/event-finance-panel";
import type { FinancePanelEvent } from "@/lib/finance/panel-types";
import { createAdminClient } from "@/lib/supabase/admin";
import { read } from "@/lib/supabase/read";
import { loadEventFinance, toFinancePanelEvent } from "@/lib/finance/event-report";
import { isCashfreeConfigured, isWebhookSecretConfigured } from "@/lib/payments/cashfree";
import { formatRupees } from "@/lib/finance/event-finance";
import { CheckoutSelfTestButton } from "@/components/admin/payments/checkout-selftest-button";
import { AlertTriangle, CheckCircle2, FileText, ShieldCheck, Webhook } from "lucide-react";

export const metadata = { title: "Payments" };
// This page reads the signed-in admin session, so it is rendered per request and always shows fresh payments.

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type LooseClient = { from: (table: string) => any };

/** Events collected through the platform checkout, with their money ledger. A failure here never hides the payment table; the page says what is missing. */
async function loadFinanceEvents(): Promise<{ events: FinancePanelEvent[]; complete: boolean }> {
  try {
    const db = createAdminClient() as unknown as LooseClient;
    const events = await read(db
      .from("events")
      .select("id,title,starts_at,settings")
      .eq("admission", "paid")
      .order("starts_at", { ascending: false })
      .limit(20));
    const checkoutEvents = (events as { id: string; settings: Record<string, unknown> | null }[])
      .filter((e) => e.settings?.paymentGateway === "cashfree");
    const loaded = await Promise.all(
      checkoutEvents.map((e) => loadEventFinance(e.id).catch((err) => {
        console.error("[admin/payments] finance load failed:", err);
        return null;
      })),
    );
    return {
      events: loaded.filter((f): f is NonNullable<typeof f> => f !== null).map(toFinancePanelEvent),
      complete: !loaded.includes(null),
    };
  } catch (err) {
    console.error("[admin/payments] finance panel unavailable:", err);
    return { events: [], complete: false };
  }
}

async function lastWebhookAt(): Promise<string | null> {
  try {
    const { data } = await createAdminClient().from("cashfree_webhook_events").select("created_at").order("created_at", { ascending: false }).limit(1).maybeSingle();
    return data?.created_at ?? null;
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
  const [res, finance, webhookAt] = await Promise.all([
    adminServices.listPayments(),
    loadFinanceEvents(),
    lastWebhookAt(),
  ]);

  const payments = res.ok ? res.data : [];
  const financeEvents = finance.events;
  const canVerify = can(ctx, "payments.verify");
  const confirmed = payments.filter((payment) => payment.status === "confirmed");
  const confirmedPaise = confirmed.reduce((sum, payment) => sum + payment.amountPaise, 0);
  const attention = payments.filter((payment) => payment.status === "needs_attention");
  const attendeeCount = financeEvents.reduce((sum, event) => sum + event.attendeeCount, 0);
  const platformFeePaise = financeEvents.reduce((sum, event) => sum + event.summary.gatewayFeePaise, 0);
  const awaiting = payments.filter((payment) => payment.status === "awaiting_payment").length;
  const checkoutReady = isCashfreeConfigured() && isWebhookSecretConfigured();

  return (
    <>
      <AdminPageHeader
        title="Payments"
        description="Every ticket payment, the finances of each event, and what happened to every order."
        isDemo={ctx.mode === "preview"}
        action={
          <Button variant="outline" render={<Link href="/admin/studio?view=payments" />} className="gap-2">
            <FileText className="size-4" aria-hidden /> Sample Receipts & Reports
          </Button>
        }
      />

      {!res.ok ? <p role="alert" className="mb-6 rounded-2xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">The payments could not be loaded. Please refresh the page.</p> : null}

      {attention.length ? (
        <div role="alert" className="mb-6 flex items-start gap-3 rounded-2xl border border-rose-200 bg-rose-50 p-4 text-rose-900 sm:p-5">
          <AlertTriangle className="mt-0.5 size-5 shrink-0 text-rose-600" aria-hidden />
          <div className="min-w-0 text-sm leading-6">
            <p className="font-semibold">{attention.length === 1 ? "One payment needs" : `${attention.length} payments need`} your attention</p>
            <p>
              The money has arrived, but the ticket could not be issued. The reason is shown in the list below. Solve it, for example by adding a seat to a full event, and press <strong>Check</strong>. If no ticket can be given, refund the payment in the Cashfree dashboard.
            </p>
          </div>
        </div>
      ) : null}

      {/* Overview */}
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
            <ShieldCheck className="size-4 text-teal-600" />
            <span>Platform Fee (4%)</span>
          </div>
          <p className="mt-2 font-semibold text-slate-900 text-sm">{attendeeCount} attendees · {formatRupees(platformFeePaise)}</p>
          <p className="text-[11px] text-slate-400 mt-0.5">4% of every confirmed ticket payment.</p>
        </div>

        <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-sm">
          <div className="flex items-center gap-2 text-slate-500 text-xs font-medium">
            <Webhook className="size-4 text-teal-600" />
            <span>Last Payment Notification</span>
          </div>
          <p className="mt-2 font-semibold text-slate-900 text-sm">{formatWhen(webhookAt)}</p>
          <p className="text-[11px] text-slate-400 mt-0.5">Signed notifications from the payment provider.</p>
        </div>
      </div>

      {/* Event money ledger and equal revenue split */}
      {!finance.complete ? <p role="alert" className="mb-6 rounded-2xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">The finances of at least one event could not be loaded, so the totals on this page are not complete. Please refresh the page.</p> : null}
      <EventFinancePanel events={financeEvents} canEdit={canVerify} />

      {/* Every order, with what happened to it */}
      <AdminPaymentsClient initialRows={payments} />
    </>
  );
}
