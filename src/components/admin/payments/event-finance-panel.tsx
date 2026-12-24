"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ChevronDown, ChevronUp, FileText, Loader2, Lock, LockOpen, Paperclip, Pencil, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { DownloadButton, Reserved } from "@/components/admin/reserved";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { errorText, jsonInit, requestJson } from "@/lib/client/request";
import { fitForUpload } from "@/lib/client/upload";
import { EXPENSE_CATEGORIES, formatRupees } from "@/lib/finance/event-finance";
import type { FinancePanelEvent } from "@/lib/finance/panel-types";

const RECEIPT_TYPES = "application/pdf,image/jpeg,image/png,image/webp";
const FIELD = "h-9 w-full rounded-lg border border-slate-200 bg-white px-2 text-xs text-slate-900";
const LABEL = "flex flex-col gap-1 text-[11px] font-semibold text-slate-600";
const LINK = "h-9 gap-1.5 rounded-lg border-slate-200 px-3 text-xs font-semibold text-slate-800";
/** The start of the sentence that tells other administrators who can do it. */
const DETAILS = "Changing the report details of an event";

function Stat({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className="min-w-0 rounded-xl border border-slate-200/70 bg-slate-50/60 px-3 py-2">
      <div className={`break-words text-base tabular-nums ${strong ? "font-bold text-slate-900" : "font-semibold text-slate-800"}`}>{value}</div>
      <div className="text-[11px] font-medium text-slate-500">{label}</div>
    </div>
  );
}

function count(n: number, word: string) {
  return `${n} ${word}${n === 1 ? "" : "s"}`;
}

/** Swaps the chosen file for one small enough to upload. */
async function shrinkFile(form: FormData, field: string) {
  const file = form.get(field);
  if (file instanceof File && file.size > 0) form.set(field, await fitForUpload(file));
}

/**
 * One event's ledger. A closed event is folded down to its name; Open shows it again without reopening its payments.
 */
export function EventFinanceCard({ event, canEdit, startOpen = false }: { event: FinancePanelEvent; canEdit: boolean; startOpen?: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = React.useState<string | null>(null);
  const [confirmClose, setConfirmClose] = React.useState(false);
  const [showClosed, setShowClosed] = React.useState(startOpen);
  const s = event.summary;
  const base = `/api/admin/events/${event.id}/finance`;
  const closed = Boolean(event.closedAt);
  const editable = canEdit && !closed;
  const nameOf = (key: string) => s.partners.find((p) => p.key === key)?.name ?? "someone else";
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });

  /** Runs one change. Success is shown only after the server confirms it was saved. */
  async function run(id: string, action: () => Promise<unknown>, done: string, failed: string): Promise<boolean> {
    if (busy) return false;
    setBusy(id);
    try {
      await action();
      toast.success(done);
      router.refresh();
      return true;
    } catch (err) {
      toast.error(errorText(err, failed));
      return false;
    } finally {
      setBusy(null);
    }
  }

  async function submitForm(e: React.FormEvent<HTMLFormElement>, id: string, path: string, fileField: string, done: string, failed: string) {
    e.preventDefault();
    const form = e.currentTarget;
    const body = new FormData(form);
    const ok = await run(id, async () => {
      await shrinkFile(body, fileField);
      await requestJson(`${base}/${path}`, { method: "POST", body }, failed);
    }, done, failed);
    if (ok) form.reset();
  }

  function saveSettings(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const body = { pgTax: String(form.get("pgTax") ?? ""), reportDate: String(form.get("reportDate") ?? "") };
    void run("settings", () => requestJson(`${base}/settings`, jsonInit("PATCH", body), "Could not save the report details."), "Report details saved.", "Could not save the report details.");
  }

  function attachReceipt(expenseId: string, file: File | undefined) {
    if (!file) return;
    const failed = "Could not attach the receipt.";
    void run(`receipt:${expenseId}`, async () => {
      const body = new FormData();
      body.set("receipt", await fitForUpload(file));
      await requestJson(`${base}/expenses/${expenseId}`, { method: "POST", body }, failed);
    }, "Receipt attached.", failed);
  }

  async function setClosed(next: boolean) {
    const failed = next ? "Could not close the event finance." : "Could not reopen the event finance.";
    const ok = await run("close", () => requestJson(`${base}/close`, jsonInit("POST", { closed: next }), failed), next ? "Event finance and revenue split closed." : "Event finance and revenue split reopened.", failed);
    if (!ok) return;
    setConfirmClose(false);
    setShowClosed(false);
  }

  const spinner = <Loader2 className="size-3.5 animate-spin" aria-hidden />;

  if (closed && !showClosed) {
    return (
      <section className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200/80 bg-white px-4 py-3 shadow-sm sm:px-5" aria-label={`Finance for ${event.title}`}>
        <h3 className="flex min-w-0 flex-wrap items-center gap-2 text-base font-bold text-slate-900">
          <span className="break-words">{event.title}</span>
          <span className="inline-flex items-center gap-1 rounded-full bg-slate-200 px-2 py-0.5 text-[11px] font-semibold text-slate-700"><Lock className="size-3" aria-hidden />Closed</span>
        </h3>
        <Button type="button" variant="outline" size="sm" aria-expanded={false} onClick={() => setShowClosed(true)} className="h-9 gap-1.5"><ChevronDown className="size-3.5" aria-hidden /> Open</Button>
      </section>
    );
  }

  return (
    <section className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-sm sm:p-5" aria-label={`Finance for ${event.title}`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="flex flex-wrap items-center gap-2 text-base font-bold text-slate-900">
            <span className="break-words">{event.title}</span>
            <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold ${closed ? "bg-slate-200 text-slate-700" : "bg-emerald-50 text-emerald-700"}`}>
              {closed ? <Lock className="size-3" aria-hidden /> : null}{closed ? "Closed" : "Payments open"}
            </span>
          </h3>
          <p className="text-xs text-slate-500">{count(event.paymentCount, "confirmed payment")} · {count(event.attendeeCount, "attendee")}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <DownloadButton href={`${base}/report`} what="Downloading the financial report" size="sm" icon={<FileText className="size-3.5" aria-hidden />} className={LINK}>Financial report (PDF)</DownloadButton>
          <DownloadButton href={`${base}/report?receipts=1`} what="Downloading the report with receipts" size="sm" icon={<FileText className="size-3.5" aria-hidden />} className={LINK}>Report with receipts (PDF)</DownloadButton>
          {closed ? <Button type="button" variant="outline" size="sm" aria-expanded onClick={() => setShowClosed(false)} className="h-9 gap-1.5"><ChevronUp className="size-3.5" aria-hidden /> Hide</Button> : null}
        </div>
      </div>

      {event.warnings.length > 0 ? (
        <p className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900" role="status">{event.warnings.join(" ")}</p>
      ) : null}

      <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
        <Stat label="Gross collection" value={formatRupees(s.grossPaise)} />
        <Stat label="Refunds" value={formatRupees(s.refundedPaise)} />
        <Stat label="Platform and gateway fee (4%)" value={formatRupees(s.gatewayFeePaise)} />
        <Stat label="PG taxes and charges" value={formatRupees(s.pgTaxPaise)} />
        <Stat label="Total expenses" value={formatRupees(s.expensesPaise)} />
        <Stat label="Adjustments" value={formatRupees(s.adjustmentsPaise)} />
        <Stat label="Net event expenses" value={formatRupees(s.netExpensesPaise)} strong />
        <Stat label={s.interimDeficit ? "Net deficit" : "Net to share"} value={formatRupees(s.netPaise)} strong />
      </div>

      {canEdit ? (
        <label className="mt-3 flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2 text-xs text-slate-700">
          <Reserved permission="finance.close" what={DETAILS}><input
            type="checkbox"
            checked={s.packagePaise === 49_900}
            disabled={!editable || busy !== null}
            onChange={(e) => {
              const enabled = e.target.checked;
              void run("package", () => requestJson(`${base}/package`, jsonInit("PATCH", { enabled }), "Could not update the package."), enabled ? "₹499 reporting package added." : "₹499 reporting package removed.", "Could not update the package.");
            }}
            className="size-4 accent-slate-900"
          /></Reserved>
          <span className="font-semibold">Include the Financial Reporting, Reconciliation &amp; Data Handling Package (₹499.00)</span>
          <span className="text-slate-500">₹199.00 reporting + ₹150.00 reconciliation + ₹150.00 data handling</span>
        </label>
      ) : null}

      <div className="mt-5 flex flex-wrap items-center justify-between gap-2">
        <h4 className="text-sm font-bold text-slate-900">Organizations and settlement</h4>
        {editable ? <Link href={`/admin/events/${event.id}/edit#organizers`} className="inline-flex items-center gap-1 text-xs font-semibold text-slate-700 underline-offset-4 hover:underline"><Pencil className="size-3" aria-hidden /> Change organizations</Link> : null}
      </div>
      <div className="mt-1 overflow-x-auto">
        <table className="w-full min-w-[42rem] text-left text-xs">
          <thead className="text-[11px] text-slate-500">
            <tr>
              <th className="py-2 pr-3 font-semibold">Organisation</th><th className="py-2 pr-3 font-semibold">Share</th><th className="py-2 pr-3 font-semibold">Advanced</th>
              <th className="py-2 pr-3 font-semibold">Adjustments</th><th className="py-2 pr-3 font-semibold">Reimbursement</th><th className="py-2 font-semibold">Still to pay</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {s.partners.map((p) => (
              <tr key={p.key}>
                <td className="py-2 pr-3 font-medium text-slate-800">{p.name}{p.hasLogo ? null : <span className="block text-[11px] font-normal text-amber-700">No logo yet</span>}</td>
                <td className="py-2 pr-3 tabular-nums">{formatRupees(p.sharePaise)}</td>
                <td className="py-2 pr-3 tabular-nums">{formatRupees(p.advancedPaise)}</td>
                <td className="py-2 pr-3 tabular-nums">{formatRupees(p.adjustmentPaise)}</td>
                <td className="py-2 pr-3 tabular-nums">
                  {p.reimbursementPaise === 0 ? "None" : (
                    <label className="flex items-center gap-1.5">
                      {formatRupees(p.reimbursementPaise)}
                      <Reserved permission="finance.close" what={DETAILS}><input
                        type="checkbox"
                        checked={p.reimbursed}
                        disabled={!editable || busy !== null}
                        onChange={(e) => {
                          const paid = e.target.checked;
                          void run(`reimbursed:${p.key}`, () => requestJson(`${base}/settings`, jsonInit("PATCH", { reimbursed: { partner: p.key, paid } }), "Could not update the reimbursement."), paid ? "Marked as paid." : "Marked as not paid.", "Could not update the reimbursement.");
                        }}
                        className="size-3.5 accent-slate-900"
                      /></Reserved>
                      Paid
                    </label>
                  )}
                </td>
                <td className="py-2 font-semibold tabular-nums">{formatRupees(p.payoutPaise)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {editable ? (
        <form key={`${s.pgTaxPaise}:${event.reportDate}`} onSubmit={saveSettings} className="mt-3 grid content-start gap-2 rounded-xl border border-slate-200/70 bg-slate-50/60 p-3 sm:grid-cols-2">
          <label className={LABEL}>PG taxes and charges (₹)<Input name="pgTax" inputMode="decimal" defaultValue={s.pgTaxPaise ? (s.pgTaxPaise / 100).toFixed(2) : ""} placeholder="0.00" className="h-9 text-xs" /></label>
          <label className={LABEL}>Date printed on the report<Input name="reportDate" type="date" defaultValue={event.reportDate ?? ""} className="h-9 text-xs" /></label>
          <p className="text-[11px] text-slate-500 sm:col-span-2">Take the taxes and charges from your Cashfree settlement. Leave the date empty to print the date the report is downloaded.</p>
          <div className="sm:col-span-2"><Reserved permission="finance.close" what={DETAILS}><Button type="submit" size="sm" disabled={busy !== null} className="h-9 gap-1.5 bg-slate-900 text-white hover:bg-slate-800">{busy === "settings" ? spinner : null} Save report details</Button></Reserved></div>
        </form>
      ) : null}

      <h4 className="mt-5 text-sm font-bold text-slate-900">Expenses</h4>
      {event.expenses.length === 0 ? (
        <p className="mt-1 text-xs text-slate-500">No expenses recorded yet.</p>
      ) : (
        <ul className="mt-2 divide-y divide-slate-100 text-xs">
          {event.expenses.map((x) => {
            const adjustment = x.entryType === "adjustment";
            const source = adjustment ? `Charged to ${nameOf(x.paidBy)}` : x.fundingSource === "event_collections" ? "Paid from the event collection" : `Advanced by ${nameOf(x.paidBy)}`;
            return (
              <li key={x.id} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 py-2">
                <span className="min-w-0 flex-1 basis-56">
                  <span className="break-words font-medium text-slate-800">{x.description}</span>
                  <span className="block text-[11px] text-slate-500">
                    {(EXPENSE_CATEGORIES as Record<string, string>)[x.category] ?? x.category} · {x.incurredOn} · {source}
                    {x.hasReceipt ? " · Receipt attached" : null}
                  </span>
                  {x.notes ? <span className="block break-words text-[11px] text-slate-500">{x.notes}</span> : null}
                </span>
                <span className="flex items-center gap-1.5">
                  <span className={`font-semibold tabular-nums ${adjustment ? "text-rose-700" : ""}`}>{adjustment ? "-" : ""}{formatRupees(x.amountPaise)}</span>
                  {editable && !adjustment ? (
                    <label className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-md px-2 font-medium text-slate-700 hover:bg-slate-100 focus-within:ring-2 focus-within:ring-slate-400">
                      {busy === `receipt:${x.id}` ? spinner : <Paperclip className="size-3.5" aria-hidden />}{x.hasReceipt ? "Replace receipt" : "Add receipt"}
                      <input type="file" accept={RECEIPT_TYPES} className="sr-only" disabled={busy !== null} aria-label={`Receipt for ${x.description}`} onChange={(e) => { attachReceipt(x.id, e.target.files?.[0]); e.target.value = ""; }} />
                    </label>
                  ) : null}
                  {editable ? (
                    <Reserved permission="records.delete" what="Deleting an expense"><Button type="button" variant="ghost" size="sm" disabled={busy !== null} className="h-7 px-2 text-rose-600 hover:bg-rose-50" aria-label={`Remove ${x.description}`}
                      onClick={() => {
                        if (window.confirm(`Delete "${x.description}"${x.hasReceipt ? " and its receipt" : ""}? This cannot be undone.`)) void run(`expense:${x.id}`, () => requestJson(`${base}/expenses/${x.id}`, { method: "DELETE" }, "Could not remove the expense."), "Expense removed.", "Could not remove the expense.");
                      }}>
                      {busy === `expense:${x.id}` ? spinner : <Trash2 className="size-3.5" />}
                    </Button></Reserved>
                  ) : null}
                </span>
              </li>
            );
          })}
        </ul>
      )}

      {editable ? (
        <form onSubmit={(e) => void submitForm(e, "add", "expenses", "receipt", "Expense saved.", "Could not save the expense.")} className="mt-4 grid gap-2 rounded-xl border border-slate-200/70 bg-slate-50/60 p-3 sm:grid-cols-2 lg:grid-cols-4">
          <label className={`${LABEL} sm:col-span-2`}>What was it for?<Input name="description" required minLength={3} maxLength={200} placeholder="Venue booking" className="h-9 text-xs" /></label>
          <label className={LABEL}>Amount (₹)<Input name="amount" required inputMode="decimal" placeholder="12500" className="h-9 text-xs" /></label>
          <label className={LABEL}>Date<Input name="incurredOn" type="date" required defaultValue={today} className="h-9 text-xs" /></label>
          <label className={`${LABEL} sm:col-span-2`}>Who paid
            <select name="source" required defaultValue="collection" className={FIELD}>
              <option value="collection">Paid from the event collection</option>
              <optgroup label="Paid from their own pocket (to be reimbursed)">
                {s.partners.map((p) => <option key={p.key} value={`advance:${p.key}`}>Advanced by {p.name}</option>)}
                <option value="advance:other">Advanced by someone else</option>
              </optgroup>
              <optgroup label="Adjustment (reduces what an organization is owed)">
                {s.partners.map((p) => <option key={p.key} value={`adjust:${p.key}`}>Charge to {p.name}</option>)}
              </optgroup>
            </select>
          </label>
          <label className={LABEL}>Category
            <select name="category" required defaultValue="venue" className={FIELD}>
              {Object.entries(EXPENSE_CATEGORIES).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
            </select>
          </label>
          <label className={LABEL}>Receipt (optional)<input name="receipt" type="file" accept={RECEIPT_TYPES} className="w-full min-w-0 text-xs file:mr-2 file:rounded-md file:border-0 file:bg-slate-200 file:px-2 file:py-1.5" /></label>
          <label className={`${LABEL} sm:col-span-2 lg:col-span-4`}>Note for the report (optional)<Input name="notes" maxLength={1000} placeholder="Shown under an adjustment or an organization's advance" className="h-9 text-xs" /></label>
          <div className="sm:col-span-2 lg:col-span-4">
            <Button type="submit" size="sm" disabled={busy !== null} className="h-9 gap-1.5 bg-slate-900 text-white hover:bg-slate-800">{busy === "add" ? spinner : <Plus className="size-3.5" />} Add entry</Button>
          </div>
        </form>
      ) : null}

      {canEdit ? (
        <div className="mt-5 border-t border-slate-200 pt-4">
          {closed ? (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="min-w-0 flex-1 basis-64 text-xs text-slate-600">
                Closed on {new Date(event.closedAt as string).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Kolkata" })}. New payments are refused and the records are locked. Both reports can still be downloaded.
              </p>
              <Reserved permission="finance.close" what="Reopening the finances of an event"><Button type="button" variant="outline" size="sm" disabled={busy !== null} onClick={() => void setClosed(false)} className="h-9 gap-1.5">{busy === "close" ? spinner : <LockOpen className="size-3.5" />} Reopen event finance and revenue split</Button></Reserved>
            </div>
          ) : confirmClose ? (
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-3" role="alertdialog" aria-label="Close event finance and revenue split">
              <p className="text-xs text-amber-900"><span className="font-semibold">Close event finance and revenue split for {event.title}?</span> Nobody will be able to pay for this event, and its expenses, organizations and report details will be locked. You can open it to view at any time, and reopen it later.</p>
              <div className="mt-2 flex flex-wrap gap-2">
                <Button type="button" size="sm" disabled={busy !== null} onClick={() => void setClosed(true)} className="h-9 gap-1.5 bg-slate-900 text-white hover:bg-slate-800">{busy === "close" ? spinner : <Lock className="size-3.5" />} Yes, close it</Button>
                <Button type="button" variant="outline" size="sm" disabled={busy !== null} onClick={() => setConfirmClose(false)} className="h-9">Keep open</Button>
              </div>
            </div>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="min-w-0 flex-1 basis-64 text-xs text-slate-600">Event finished and everything recorded? Close it to stop new payments and lock the records.</p>
              <Reserved permission="finance.close" what="Closing the finances of an event"><Button type="button" variant="outline" size="sm" disabled={busy !== null} onClick={() => setConfirmClose(true)} className="h-9 gap-1.5"><Lock className="size-3.5" /> Close event finance and revenue split</Button></Reserved>
            </div>
          )}
        </div>
      ) : null}
    </section>
  );
}

/** Event money ledger: collected, fees, expenses and each partner's equal share, with the report PDFs. */
export function EventFinancePanel({ events, canEdit }: { events: FinancePanelEvent[]; canEdit: boolean }) {
  if (events.length === 0) return null;
  return (
    <div className="mb-8 space-y-4">
      <div>
        <h2 className="text-lg font-bold text-slate-900">Event finance and revenue split</h2>
        <p className="text-xs text-slate-500">The amount left after refunds, fees, taxes and net expenses is shared equally between the organizations chosen for each event.</p>
      </div>
      {events.map((e) => <EventFinanceCard key={e.id} event={e} canEdit={canEdit} />)}
    </div>
  );
}
