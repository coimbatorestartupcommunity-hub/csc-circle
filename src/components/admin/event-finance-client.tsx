"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Loader2, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";

const CATEGORIES = [
  ["venue", "Venue"],
  ["food", "Food"],
  ["decor", "Decor"],
  ["printing", "Printing"],
  ["marketing", "Marketing"],
  ["equipment", "Equipment"],
  ["speaker", "Speaker"],
  ["transport", "Transport"],
  ["other", "Other"],
] as const;

const PAID_BY = [
  ["csc", "Coimbatore Startup Community"],
  ["rotaract_texcity", "Rotaract Club of Coimbatore Texcity"],
  ["she_builds", "She Builds Coimbatore"],
  ["other", "Someone else"],
] as const;

const fieldCls =
  "h-9 w-full rounded-xl border border-brand-border bg-white px-3 text-xs text-brand-ink outline-none focus-visible:ring-2 focus-visible:ring-brand-accent/40";

export function AddExpenseForm({ eventId }: { eventId: string }) {
  const router = useRouter();
  const [busy, setBusy] = React.useState(false);
  const formRef = React.useRef<HTMLFormElement>(null);
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await fetch(`/api/admin/events/${eventId}/finance/expenses`, { method: "POST", body: new FormData(e.currentTarget) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(data.error ?? "Could not save the expense.");
        return;
      }
      toast.success("Expense saved.");
      formRef.current?.reset();
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  return (
    <form ref={formRef} onSubmit={onSubmit} className="grid gap-3 rounded-2xl border border-brand-border bg-white p-4 sm:grid-cols-2 lg:grid-cols-3">
      <label className="text-xs font-semibold text-brand-ink sm:col-span-2 lg:col-span-3">
        What was it for?
        <input name="description" required minLength={3} maxLength={200} placeholder="e.g. Venue booking, Living Room" className={`mt-1 ${fieldCls}`} />
      </label>
      <label className="text-xs font-semibold text-brand-ink">
        Amount (₹)
        <input name="amount" required inputMode="decimal" placeholder="e.g. 12500" className={`mt-1 ${fieldCls}`} />
      </label>
      <label className="text-xs font-semibold text-brand-ink">
        Category
        <select name="category" defaultValue="other" className={`mt-1 ${fieldCls}`}>
          {CATEGORIES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
      </label>
      <label className="text-xs font-semibold text-brand-ink">
        Paid by
        <select name="paidBy" defaultValue="csc" className={`mt-1 ${fieldCls}`}>
          {PAID_BY.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
      </label>
      <label className="text-xs font-semibold text-brand-ink">
        Date
        <input name="incurredOn" type="date" required defaultValue={today} className={`mt-1 ${fieldCls}`} />
      </label>
      <label className="text-xs font-semibold text-brand-ink sm:col-span-1 lg:col-span-2">
        Receipt (PDF or photo, up to 8 MB)
        <input name="receipt" type="file" accept="application/pdf,image/jpeg,image/png,image/webp" className={`mt-1 ${fieldCls} pt-1.5`} />
      </label>
      <label className="text-xs font-semibold text-brand-ink sm:col-span-2 lg:col-span-3">
        Notes (optional)
        <input name="notes" maxLength={1000} className={`mt-1 ${fieldCls}`} />
      </label>
      <div className="sm:col-span-2 lg:col-span-3">
        <Button type="submit" disabled={busy} className="gap-2">
          {busy ? <Loader2 className="size-4 animate-spin" /> : <Plus className="size-4" />}
          Add expense
        </Button>
      </div>
    </form>
  );
}

export function DeleteExpenseButton({ eventId, expenseId, label }: { eventId: string; expenseId: string; label: string }) {
  const router = useRouter();
  const [busy, setBusy] = React.useState(false);
  return (
    <button
      type="button"
      disabled={busy}
      aria-label={`Delete expense ${label}`}
      onClick={async () => {
        if (!window.confirm(`Delete "${label}" and its receipt? This cannot be undone.`)) return;
        setBusy(true);
        try {
          const res = await fetch(`/api/admin/events/${eventId}/finance/expenses/${expenseId}`, { method: "DELETE" });
          if (!res.ok) {
            const data = await res.json().catch(() => ({}));
            toast.error(data.error ?? "Could not delete.");
            return;
          }
          toast.success("Expense deleted.");
          router.refresh();
        } finally {
          setBusy(false);
        }
      }}
      className="rounded-lg p-1.5 text-rose-600 transition hover:bg-rose-50 disabled:opacity-50"
    >
      {busy ? <Loader2 className="size-4 animate-spin" /> : <Trash2 className="size-4" />}
    </button>
  );
}
