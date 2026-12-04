import Link from "next/link";
import { ArrowLeft, FileText } from "lucide-react";
import { AdminPageHeader } from "@/components/admin/admin-page-header";
import { AddExpenseForm, DeleteExpenseButton } from "@/components/admin/event-finance-client";
import { requireAdminPagePermission } from "@/lib/admin/gate";
import { loadEventFinance } from "@/lib/finance/event-report";
import { formatRupees, PARTNER_NAMES } from "@/lib/finance/event-finance";

export const metadata = { title: "Event finance" };
export const instant = false;

const btn =
  "inline-flex h-9 shrink-0 items-center justify-center gap-2 rounded-xl border border-brand-border bg-white px-3.5 text-xs font-semibold text-brand-ink shadow-2xs transition hover:bg-brand-cloud";

export default async function EventFinancePage({ params }: { params: Promise<{ eventId: string }> }) {
  const { eventId } = await params;
  await requireAdminPagePermission("payments.verify");
  if (!/^[0-9a-f-]{36}$/i.test(eventId)) return <p className="text-brand-muted">Event not found.</p>;

  const finance = await loadEventFinance(eventId).catch(() => undefined);
  if (finance === undefined) return <p className="text-brand-muted">Could not load the finances right now. Please try again.</p>;
  if (finance === null) return <p className="text-brand-muted">Event not found.</p>;
  const s = finance.summary;

  return (
    <div className="space-y-6">
      <Link href={`/admin/events/${eventId}/registrations`} className="inline-flex items-center gap-2 text-xs font-semibold text-brand-muted hover:text-brand-ink">
        <ArrowLeft className="size-4" /> Back to registrations
      </Link>

      <AdminPageHeader
        title="Event finance"
        description={`${finance.event.title}: ${finance.paymentCount} paid registration(s), ${finance.attendeeCount} attendee(s)`}
        action={
          <div className="flex flex-wrap items-center gap-2">
            <a href={`/api/admin/events/${eventId}/finance/report`} target="_blank" rel="noreferrer" className={btn}>
              <FileText className="size-4" /> Report PDF
            </a>
            <a href={`/api/admin/events/${eventId}/finance/report?receipts=1`} target="_blank" rel="noreferrer" className={btn}>
              <FileText className="size-4" /> Report with receipts
            </a>
          </div>
        }
      />

      {finance.warnings.length > 0 ? (
        <div role="status" className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-900">
          <p className="font-semibold">Check before sharing the report</p>
          <ul className="mt-1 list-disc space-y-0.5 pl-4">
            {finance.warnings.map((w) => <li key={w}>{w}</li>)}
          </ul>
        </div>
      ) : null}

      <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {[
          ["Collected", formatRupees(s.collectedPaise), s.refundedPaise > 0 ? `after ${formatRupees(s.refundedPaise)} refunds` : "ticket receipts"],
          ["Razorpay fees", formatRupees(s.gatewayFeePaise), finance.feesComplete ? "fee plus tax on fee" : "incomplete"],
          ["Expenses", formatRupees(s.expensesPaise), `${finance.expenses.length} item(s)`],
          ["Net to share", formatRupees(s.netPaise), "split three ways equally"],
        ].map(([label, value, hint]) => (
          <div key={label} className="rounded-2xl border border-brand-border bg-white p-4">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-brand-muted">{label}</p>
            <p className="mt-1 text-xl font-bold text-brand-ink">{value}</p>
            <p className="text-[11px] text-brand-muted">{hint}</p>
          </div>
        ))}
      </section>

      <section className="overflow-hidden rounded-2xl border border-brand-border bg-white">
        <h2 className="border-b border-brand-border bg-brand-cloud/60 px-4 py-2.5 text-xs font-semibold text-brand-ink">Split (one-third each)</h2>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="text-brand-muted">
              <tr><th className="px-4 py-2 font-semibold">Organisation</th><th className="px-4 py-2 font-semibold">Share</th><th className="px-4 py-2 font-semibold">Expenses advanced</th><th className="px-4 py-2 font-semibold">To be paid</th></tr>
            </thead>
            <tbody>
              {s.partners.map((p) => (
                <tr key={p.key} className="border-t border-brand-border">
                  <td className="px-4 py-2 font-medium text-brand-ink">{p.name}</td>
                  <td className="px-4 py-2">{formatRupees(p.sharePaise)}</td>
                  <td className="px-4 py-2">{formatRupees(p.advancedPaise)}</td>
                  <td className="px-4 py-2 font-semibold">{formatRupees(p.payoutPaise)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="space-y-3">
        <h2 className="text-sm font-semibold text-brand-ink">Add an expense</h2>
        <AddExpenseForm eventId={eventId} />
      </section>

      <section className="overflow-hidden rounded-2xl border border-brand-border bg-white">
        <h2 className="border-b border-brand-border bg-brand-cloud/60 px-4 py-2.5 text-xs font-semibold text-brand-ink">Expenses</h2>
        {finance.expenses.length === 0 ? (
          <p className="p-4 text-xs text-brand-muted">No expenses yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="text-brand-muted">
                <tr><th className="px-4 py-2 font-semibold">Date</th><th className="px-4 py-2 font-semibold">Description</th><th className="px-4 py-2 font-semibold">Paid by</th><th className="px-4 py-2 font-semibold">Amount</th><th className="px-4 py-2 font-semibold">Receipt</th><th className="px-4 py-2"><span className="sr-only">Actions</span></th></tr>
              </thead>
              <tbody>
                {finance.expenses.map((e) => (
                  <tr key={e.id} className="border-t border-brand-border">
                    <td className="whitespace-nowrap px-4 py-2">{e.incurredOn}</td>
                    <td className="px-4 py-2 text-brand-ink">{e.description}</td>
                    <td className="px-4 py-2">{e.paidBy === "other" ? "Someone else" : PARTNER_NAMES[e.paidBy]}</td>
                    <td className="whitespace-nowrap px-4 py-2 font-semibold">{formatRupees(e.amountPaise)}</td>
                    <td className="px-4 py-2">{e.receiptPath ? "Attached" : <span className="text-amber-700">Missing</span>}</td>
                    <td className="px-4 py-2 text-right"><DeleteExpenseButton eventId={eventId} expenseId={e.id} label={e.description} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
