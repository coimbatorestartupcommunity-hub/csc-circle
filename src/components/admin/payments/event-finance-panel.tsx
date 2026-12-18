"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { FileText, Loader2, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { formatRupees } from "@/lib/finance/event-finance";

export interface FinancePanelEvent {
  id: string;
  title: string;
  startsAt: string;
  paymentCount: number;
  attendeeCount: number;
  feesComplete: boolean;
  warnings: string[];
  summary: {
    grossPaise: number;
    refundedPaise: number;
    collectedPaise: number;
    gatewayFeePaise: number;
    expensesPaise: number;
    netPaise: number;
    packagePaise: number;
    directDisbursementPaise: number;
    reimbursableAdvancePaise: number;
    finalNetPaise: number;
    interimDeficit: boolean;
    partners: { key: string; name: string; sharePaise: number; advancedPaise: number; payoutPaise: number }[];
  };
  expenses: { id: string; description: string; category: string; amountPaise: number; paidBy: string; fundingSource?: "event_collections" | "out_of_pocket_advance"; incurredOn: string; hasReceipt: boolean }[];
}

const CATEGORIES = ["venue", "food", "decor", "printing", "marketing", "equipment", "speaker", "transport", "other"] as const;
const PAID_BY = [
  { value: "csc", label: "Coimbatore Startup Community" },
  { value: "rotaract_texcity", label: "Rotaract Club of Coimbatore Texcity" },
  { value: "she_builds", label: "She Builds Coimbatore" },
  { value: "other", label: "Other" },
] as const;

function Stat({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className="rounded-xl border border-slate-200/70 bg-slate-50/60 px-3 py-2">
      <div className={`text-base tabular-nums ${strong ? "font-bold text-slate-900" : "font-semibold text-slate-800"}`}>{value}</div>
      <div className="text-[11px] font-medium text-slate-500">{label}</div>
    </div>
  );
}

function EventFinanceCard({ event, canEdit }: { event: FinancePanelEvent; canEdit: boolean }) {
  const router = useRouter();
  const [saving, setSaving] = React.useState(false);
  const [removing, setRemoving] = React.useState<string | null>(null);
  const [packageSaving, setPackageSaving] = React.useState(false);
  const formRef = React.useRef<HTMLFormElement>(null);
  const s = event.summary;

  async function addExpense(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await fetch(`/api/admin/events/${event.id}/finance/expenses`, { method: "POST", body: new FormData(e.currentTarget) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Could not add the expense.");
      toast.success("Expense added.");
      formRef.current?.reset();
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not add the expense.");
    } finally {
      setSaving(false);
    }
  }

  async function removeExpense(id: string) {
    setRemoving(id);
    try {
      const res = await fetch(`/api/admin/events/${event.id}/finance/expenses/${id}`, { method: "DELETE" });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || "Could not remove the expense.");
      toast.success("Expense removed.");
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not remove the expense.");
    } finally {
      setRemoving(null);
    }
  }

  async function setPackage(enabled: boolean) {
    setPackageSaving(true);
    try {
      const res = await fetch(`/api/admin/events/${event.id}/finance/package`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ enabled }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Could not update the package.");
      toast.success(enabled ? "₹499 reporting package enabled." : "₹499 reporting package removed.");
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not update the package.");
    } finally {
      setPackageSaving(false);
    }
  }

  return (
    <section className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm" aria-label={`Finance for ${event.title}`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-base font-bold text-slate-900">{event.title}</h3>
          <p className="text-xs text-slate-500">{event.paymentCount} confirmed payment{event.paymentCount === 1 ? "" : "s"} · {event.attendeeCount} attendee{event.attendeeCount === 1 ? "" : "s"}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <a href={`/api/admin/events/${event.id}/finance/report`} target="_blank" rel="noreferrer" className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 px-3 text-xs font-semibold text-slate-800 hover:bg-slate-50">
            <FileText className="size-3.5" /> Financial report (PDF)
          </a>
          <a href={`/api/admin/events/${event.id}/finance/report?receipts=1`} target="_blank" rel="noreferrer" className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 px-3 text-xs font-semibold text-slate-800 hover:bg-slate-50">
            <FileText className="size-3.5" /> Report with receipts
          </a>
        </div>
      </div>

      {event.warnings.length > 0 || !event.feesComplete ? (
        <p className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900" role="status">
          {!event.feesComplete ? "Some payment-gateway fees could not be fetched, so the fee total is a lower bound. " : ""}
          {event.warnings.join(" ")}
        </p>
      ) : null}

      <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
        <Stat label="Gross collected" value={formatRupees(s.grossPaise)} />
        <Stat label="Refunded" value={formatRupees(s.refundedPaise)} />
        <Stat label="Gateway fees" value={formatRupees(s.gatewayFeePaise)} />
        <Stat label="Optional ₹499 package" value={formatRupees(s.packagePaise)} />
        <Stat label="Pool disbursements" value={formatRupees(s.directDisbursementPaise)} />
        <Stat label="Reimbursable advances" value={formatRupees(s.reimbursableAdvancePaise)} />
      </div>
      <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-3">
        <Stat label="Approved expenses" value={formatRupees(s.expensesPaise)} />
        <Stat label={s.interimDeficit ? "Interim deficit" : "Final net distributable"} value={formatRupees(s.finalNetPaise)} strong />
        <Stat label="Each organiser share" value={s.interimDeficit ? "Pending registrations" : formatRupees(s.partners[0]?.sharePaise ?? 0)} strong />
      </div>

      {canEdit ? (
        <label className="mt-3 flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2 text-xs text-slate-700">
          <input
            type="checkbox"
            checked={s.packagePaise === 49_900}
            disabled={packageSaving}
            onChange={(e) => void setPackage(e.target.checked)}
            className="size-4 accent-slate-900"
          />
          <span className="font-semibold">Include Financial Reporting, Reconciliation &amp; Data Handling Package - ₹499.00</span>
          <span className="text-slate-500">₹199.00 reporting + ₹150.00 reconciliation + ₹150.00 data handling</span>
        </label>
      ) : null}

      <div className="mt-4 overflow-x-auto">
        <table className="w-full min-w-[34rem] text-left text-xs">
          <thead className="text-[11px] uppercase tracking-wide text-slate-500">
            <tr><th className="py-2 pr-3">Organiser</th><th className="py-2 pr-3">Share</th><th className="py-2 pr-3">Expenses advanced</th><th className="py-2">To settle</th></tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {s.partners.map((p) => (
              <tr key={p.key}>
                <td className="py-2 pr-3 font-medium text-slate-800">{p.name}</td>
                <td className="py-2 pr-3 tabular-nums">{formatRupees(p.sharePaise)}</td>
                <td className="py-2 pr-3 tabular-nums">{formatRupees(p.advancedPaise)}</td>
                <td className="py-2 font-semibold tabular-nums">{formatRupees(p.payoutPaise)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <h4 className="mt-5 text-sm font-bold text-slate-900">Expenses</h4>
      {event.expenses.length === 0 ? (
        <p className="mt-1 text-xs text-slate-500">No expenses recorded yet. Every expense needs a receipt before it is reimbursed.</p>
      ) : (
        <ul className="mt-2 divide-y divide-slate-100 text-xs">
          {event.expenses.map((x) => (
            <li key={x.id} className="flex items-center justify-between gap-3 py-2">
              <span className="min-w-0">
                <span className="font-medium text-slate-800">{x.description}</span>
                <span className="block text-[11px] text-slate-500 capitalize">
                  {x.category} · {x.incurredOn} · paid by {PAID_BY.find((p) => p.value === x.paidBy)?.label ?? x.paidBy} ·
                  {" "}{x.fundingSource === "event_collections"
                    ? "Paid from event collections · ₹0 reimbursement owed"
                    : "Out-of-pocket reimbursable advance"} · {x.hasReceipt ? "receipt on file" : "no receipt yet"}
                </span>
              </span>
              <span className="flex items-center gap-2">
                <span className="font-semibold tabular-nums">{formatRupees(x.amountPaise)}</span>
                {canEdit ? (
                  <Button type="button" variant="ghost" size="sm" disabled={removing === x.id} onClick={() => removeExpense(x.id)} className="h-7 px-2 text-rose-600 hover:bg-rose-50" aria-label={`Remove ${x.description}`}>
                    {removing === x.id ? <Loader2 className="size-3.5 animate-spin" /> : <Trash2 className="size-3.5" />}
                  </Button>
                ) : null}
              </span>
            </li>
          ))}
        </ul>
      )}

      {canEdit ? (
        <form ref={formRef} onSubmit={addExpense} className="mt-4 grid gap-2 rounded-xl border border-slate-200/70 bg-slate-50/60 p-3 sm:grid-cols-6">
          <Input name="description" required minLength={3} maxLength={200} placeholder="What was it for?" aria-label="Expense description" className="sm:col-span-3" />
          <Input name="amount" required inputMode="decimal" placeholder="Amount in ₹" aria-label="Amount in rupees" className="sm:col-span-1" />
          <Input name="incurredOn" type="date" required aria-label="Date of expense" className="sm:col-span-2" />
          <select name="category" required defaultValue="food" aria-label="Category" className="h-9 rounded-lg border border-slate-200 bg-white px-2 text-xs capitalize sm:col-span-2">
            {CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
          <select name="paidBy" required defaultValue="csc" aria-label="Paid by" className="h-9 rounded-lg border border-slate-200 bg-white px-2 text-xs sm:col-span-2">
            {PAID_BY.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
          </select>
          <select name="fundingSource" required defaultValue="out_of_pocket_advance" aria-label="Funding source" className="h-9 rounded-lg border border-slate-200 bg-white px-2 text-xs sm:col-span-3">
            <option value="event_collections">Paid from event collections / pool</option>
            <option value="out_of_pocket_advance">Out-of-pocket reimbursable advance</option>
          </select>
          <input name="receipt" type="file" accept="application/pdf,image/jpeg,image/png,image/webp" aria-label="Receipt (PDF or image, up to 8 MB)" className="text-xs file:mr-2 file:rounded-md file:border-0 file:bg-slate-200 file:px-2 file:py-1.5 sm:col-span-2" />
          <div className="sm:col-span-6">
            <Button type="submit" size="sm" disabled={saving} className="h-9 gap-1.5 bg-slate-900 text-white hover:bg-slate-800">
              {saving ? <Loader2 className="size-3.5 animate-spin" /> : <Plus className="size-3.5" />} Add expense
            </Button>
          </div>
        </form>
      ) : null}
    </section>
  );
}

/** Event money ledger: collected, fees, approved expenses and each organiser's equal share, with the final report PDF. */
export function EventFinancePanel({ events, canEdit }: { events: FinancePanelEvent[]; canEdit: boolean }) {
  if (events.length === 0) return null;
  return (
    <div className="mb-8 space-y-4">
      <div>
        <h2 className="text-lg font-bold text-slate-900">Event finance &amp; revenue split</h2>
        <p className="text-xs text-slate-500">Net revenue (collected less refunds, gateway fees and approved expenses) is shared equally between the organisers. Download the final report once the event is settled.</p>
      </div>
      {events.map((e) => <EventFinanceCard key={e.id} event={e} canEdit={canEdit} />)}
    </div>
  );
}
