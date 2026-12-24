"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Search, History, ShieldCheck, ChevronDown, ChevronUp, RefreshCw, Trash2, AlertTriangle, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Reserved } from "@/components/admin/reserved";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PaymentAuditTimeline } from "./payment-audit-timeline";
import type { EnrichedAdminPaymentRow } from "@/types/admin-payments";
import { apiFetch } from "@/lib/client/request";
import { formatRupees } from "@/lib/finance/event-finance";

const STATUS_LABELS: Record<string, string> = {
  verified: "Confirmed",
  reconciled: "Confirmed",
  pending_verification: "Awaiting payment",
  processing: "Processing",
  failed: "Failed",
  expired: "Expired",
  cancelled: "Cancelled",
};

function isConfirmed(status: string) {
  return status === "verified" || status === "reconciled";
}

function formatWhen(iso?: string | null) {
  if (!iso) return "—";
  return new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata" }).format(new Date(iso));
}

/** Platform-checkout payments: who paid, for which event, how much, how, when and the audit trail. */
export function AdminPaymentsClient({ initialRows, canVerify }: { initialRows: EnrichedAdminPaymentRow[]; canVerify: boolean }) {
  const router = useRouter();
  const [deletedIds, setDeletedIds] = React.useState<Set<string>>(() => new Set());
  const [search, setSearch] = React.useState("");
  const [statusFilter, setStatusFilter] = React.useState("all");
  const [eventFilter, setEventFilter] = React.useState("all");
  const [expandedRowId, setExpandedRowId] = React.useState<string | null>(null);
  const [deleteOrder, setDeleteOrder] = React.useState<EnrichedAdminPaymentRow | null>(null);
  const [deleting, setDeleting] = React.useState(false);

  const rows = React.useMemo(() => initialRows.filter((r) => !deletedIds.has(r.id)), [initialRows, deletedIds]);
  const eventNames = React.useMemo(() => [...new Set(rows.map((r) => r.event))].sort(), [rows]);

  const handleDeleteOrder = async () => {
    if (!deleteOrder) return;
    setDeleting(true);
    try {
      const res = await apiFetch("/api/admin/payments/delete", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ orderId: deleteOrder.id }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || "Could not delete this payment record.");
      toast.success(`Payment order ${deleteOrder.reference} deleted.`);
      setDeletedIds((prev) => new Set(prev).add(deleteOrder.id));
      setDeleteOrder(null);
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to delete the payment record.");
    } finally {
      setDeleting(false);
    }
  };

  const filteredRows = React.useMemo(() => {
    const q = search.toLowerCase().trim();
    return rows.filter((row) => {
      if (q) {
        const haystack = [row.reference, row.attendee, row.event, row.gatewayPaymentId, row.email, row.whatsapp, row.organization]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      if (statusFilter === "confirmed" && !isConfirmed(row.status)) return false;
      if (statusFilter === "awaiting" && (isConfirmed(row.status) || row.status === "failed" || row.status === "expired" || row.status === "cancelled")) return false;
      if (statusFilter === "failed" && !(row.status === "failed" || row.status === "expired" || row.status === "cancelled")) return false;
      if (eventFilter !== "all" && row.event !== eventFilter) return false;
      return true;
    });
  }, [rows, search, statusFilter, eventFilter]);

  const selectClass =
    "h-9 min-w-0 max-w-full rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 outline-none focus:border-teal-500 focus:ring-1 focus:ring-teal-500";

  return (
    <div className="flex min-w-0 flex-col gap-4">
      <div className="flex flex-col gap-3 rounded-2xl border border-slate-200/80 bg-white p-4 shadow-sm lg:flex-row lg:items-center lg:justify-between">
        <div className="relative min-w-0 flex-1">
          <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by order, payment ID, name, email, WhatsApp or organisation..."
            className="pl-9 text-xs"
          />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className={selectClass} aria-label="Filter by status">
            <option value="all">All statuses</option>
            <option value="confirmed">Confirmed</option>
            <option value="awaiting">Awaiting payment</option>
            <option value="failed">Failed / expired</option>
          </select>
          <select value={eventFilter} onChange={(e) => setEventFilter(e.target.value)} className={selectClass} aria-label="Filter by event">
            <option value="all">All events</option>
            {eventNames.map((name) => (
              <option key={name} value={name}>{name}</option>
            ))}
          </select>
          <Button variant="outline" size="sm" onClick={() => router.refresh()} className="h-9 gap-1.5 text-xs text-slate-600 hover:text-slate-900" title="Refresh table">
            <RefreshCw className="size-3.5" />
            <span>Refresh</span>
          </Button>
        </div>
      </div>

      <div className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-sm">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[860px] border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-slate-100 bg-slate-50/75 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                <th className="px-4 py-3">Payment</th>
                <th className="px-4 py-3">Attendee</th>
                <th className="px-4 py-3">Event</th>
                <th className="px-4 py-3">Amount</th>
                <th className="px-4 py-3">Paid on</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredRows.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-10 text-center italic text-slate-400">
                    {rows.length === 0 ? "No ticket payments yet. They appear here as soon as someone starts checkout." : "No payments match these filters."}
                  </td>
                </tr>
              ) : (
                filteredRows.map((row) => {
                  const isExpanded = expandedRowId === row.id;
                  const confirmed = isConfirmed(row.status);
                  const failed = row.status === "failed" || row.status === "expired" || row.status === "cancelled";
                  return (
                    <React.Fragment key={row.id}>
                      <tr className="align-top transition hover:bg-slate-50/50">
                        <td className="max-w-[220px] px-4 py-3.5">
                          <p className="break-all font-mono font-medium text-slate-900">{row.reference}</p>
                          {row.gatewayPaymentId ? (
                            <p className="mt-0.5 break-all font-mono text-[10px] font-normal text-slate-400">{row.gatewayPaymentId}</p>
                          ) : null}
                          {row.method ? <p className="mt-0.5 text-[10px] text-slate-500">{row.method}</p> : null}
                        </td>
                        <td className="max-w-[220px] px-4 py-3.5">
                          <p className="break-words font-semibold text-slate-800">{row.attendee}</p>
                          {row.email ? <p className="break-all text-[11px] text-slate-500">{row.email}</p> : null}
                          {row.whatsapp ? <p className="text-[11px] text-slate-500">{row.whatsapp}</p> : null}
                          {row.organization ? <p className="break-words text-[10px] text-slate-400">{row.organization}</p> : null}
                        </td>
                        <td className="max-w-[200px] px-4 py-3.5">
                          <p className="break-words text-slate-700">{row.event}</p>
                          {row.attendeeCount ? (
                            <p className="text-[10px] text-slate-400">{row.attendeeCount} attendee{row.attendeeCount > 1 ? "s" : ""}</p>
                          ) : null}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3.5 font-bold text-slate-900">{formatRupees(Math.round(row.amount * 100))}</td>
                        <td className="whitespace-nowrap px-4 py-3.5 text-slate-600">
                          {formatWhen(row.paidAt ?? (confirmed ? row.verifiedAt : null))}
                          <p className="text-[10px] text-slate-400">Started {formatWhen(row.createdAt)}</p>
                        </td>
                        <td className="px-4 py-3.5">
                          <span
                            className={`inline-flex items-center whitespace-nowrap rounded-full border px-2 py-0.5 text-[11px] font-medium ${
                              confirmed
                                ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                                : failed
                                  ? "border-rose-200 bg-rose-50 text-rose-700"
                                  : "border-amber-200 bg-amber-50 text-amber-700"
                            }`}
                          >
                            {STATUS_LABELS[row.status] ?? row.status.replace(/_/g, " ")}
                          </span>
                        </td>
                        <td className="px-4 py-3.5 text-right">
                          <div className="flex items-center justify-end gap-1.5">
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => setExpandedRowId((prev) => (prev === row.id ? null : row.id))}
                              className="h-7 px-2 text-[11px] text-slate-500 hover:text-slate-900"
                              title="Show payment timeline"
                              aria-expanded={isExpanded}
                            >
                              <History className="mr-1 size-3.5" />
                              {isExpanded ? <ChevronUp className="size-3" /> : <ChevronDown className="size-3" />}
                            </Button>
                            {canVerify && !confirmed ? (
                              <Reserved permission="records.delete" what="Deleting a payment record">
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  onClick={() => setDeleteOrder(row)}
                                  className="h-7 px-2 text-[11px] text-rose-500 hover:bg-rose-50 hover:text-rose-700"
                                  title="Delete this unpaid order"
                                >
                                  <Trash2 className="size-3.5" />
                                </Button>
                              </Reserved>
                            ) : null}
                          </div>
                        </td>
                      </tr>

                      {isExpanded ? (
                        <tr className="bg-slate-50/70">
                          <td colSpan={7} className="border-y border-slate-200/60 px-6 py-4">
                            <div className="space-y-3">
                              <h4 className="flex items-center gap-1.5 text-xs font-bold text-slate-800">
                                <ShieldCheck className="size-4 text-teal-600" />
                                Payment timeline for {row.reference}
                              </h4>
                              <div className="rounded-xl border border-slate-200/80 bg-white p-4 shadow-inner">
                                <PaymentAuditTimeline items={row.timeline} />
                              </div>
                            </div>
                          </td>
                        </tr>
                      ) : null}
                    </React.Fragment>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {deleteOrder ? (
        <div role="dialog" aria-modal="true" aria-labelledby="delete-modal-title" className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md overflow-hidden rounded-2xl bg-white shadow-2xl ring-1 ring-slate-900/10">
            <div className="p-6">
              <div className="flex items-start gap-3">
                <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-rose-100 text-rose-600">
                  <AlertTriangle className="size-5" />
                </div>
                <div>
                  <h3 id="delete-modal-title" className="text-base font-bold text-slate-900">Delete unpaid order</h3>
                  <p className="mt-1 text-xs leading-relaxed text-slate-500">
                    This removes an order that was never paid. Confirmed payments can&apos;t be deleted.
                  </p>
                </div>
              </div>
              <div className="mt-4 space-y-2 rounded-xl border border-slate-200/80 bg-slate-50/80 p-3.5 text-xs">
                <div className="flex justify-between gap-3"><span className="font-medium text-slate-500">Order</span><span className="break-all font-mono font-bold text-slate-900">{deleteOrder.reference}</span></div>
                <div className="flex justify-between gap-3"><span className="font-medium text-slate-500">Attendee</span><span className="font-semibold text-slate-800">{deleteOrder.attendee}</span></div>
                <div className="flex justify-between gap-3"><span className="font-medium text-slate-500">Event</span><span className="max-w-[200px] truncate text-slate-700">{deleteOrder.event}</span></div>
                <div className="flex justify-between gap-3"><span className="font-medium text-slate-500">Amount</span><span className="font-bold text-slate-900">{formatRupees(Math.round(deleteOrder.amount * 100))}</span></div>
              </div>
              <div className="mt-5 flex items-center justify-end gap-2.5">
                <Button type="button" variant="outline" size="sm" disabled={deleting} onClick={() => setDeleteOrder(null)} className="rounded-xl text-xs font-medium">Cancel</Button>
                <Button type="button" size="sm" disabled={deleting} onClick={() => void handleDeleteOrder()} className="gap-1.5 rounded-xl bg-rose-600 text-xs font-semibold text-white hover:bg-rose-700">
                  {deleting ? <Loader2 className="size-3.5 animate-spin" /> : <Trash2 className="size-3.5" />}
                  {deleting ? "Deleting…" : "Delete order"}
                </Button>
              </div>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
