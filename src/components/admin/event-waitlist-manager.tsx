"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Copy, Loader2, Send, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { apiFetch } from "@/lib/client/request";

export type WaitlistRow = {
  id: string;
  fullName: string;
  email: string;
  whatsapp: string;
  organization: string | null;
  notes: string | null;
  status: "waiting" | "invited" | "paid" | "expired";
  joinedAt: string;
  invitedAt: string | null;
  inviteExpiresAt: string | null;
};

const statusLabel: Record<WaitlistRow["status"], string> = {
  waiting: "Waitlisted",
  invited: "Payment link sent",
  paid: "Paid · pass issued",
  expired: "Link expired",
};
const statusTone: Record<WaitlistRow["status"], string> = {
  waiting: "bg-amber-50 text-amber-800 ring-amber-200",
  invited: "bg-sky-50 text-sky-800 ring-sky-200",
  paid: "bg-emerald-50 text-emerald-800 ring-emerald-200",
  expired: "bg-brand-cloud text-brand-muted ring-brand-border",
};

function formatIst(iso: string | null) {
  if (!iso) return "";
  return new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }).format(new Date(iso));
}

/** Waitlist for one event: call the person, then send them a payment link by email and WhatsApp. */
export function EventWaitlistManager({ eventId, rows, canManage }: { eventId: string; rows: WaitlistRow[]; canManage: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);

  async function act(row: WaitlistRow, action: "send_payment_link" | "remove") {
    const message =
      action === "remove"
        ? `Remove ${row.fullName} from the waitlist? Any payment link already sent will stop working.`
        : `${row.status === "waiting" ? "Send" : "Send a new"} payment link to ${row.fullName}?\n\nIt goes to ${row.email} and WhatsApp ${row.whatsapp}, and works for 3 days.${row.status === "invited" ? " The earlier link will stop working." : ""}`;
    if (!window.confirm(message)) return;
    setBusy(`${row.id}:${action}`);
    try {
      const response = await apiFetch(`/api/admin/events/${eventId}/waitlist/${row.id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || "Something went wrong.");
      if (action === "remove") {
        toast.success(`${row.fullName} was removed from the waitlist.`);
      } else {
        const channels = [result.emailSent ? "email" : "", result.whatsappQueued ? "WhatsApp" : ""].filter(Boolean).join(" and ");
        toast.success(`Payment link sent to ${row.fullName} by ${channels}.`);
        if (!result.emailSent || !result.whatsappQueued) {
          toast.warning(`${result.emailSent ? "WhatsApp" : "Email"} could not be sent. Use "Copy link" to share it yourself.`);
        }
        if (result.link) sessionStorage.setItem(`csc_waitlist_link_${row.id}`, result.link);
      }
      router.refresh();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Something went wrong.");
    } finally {
      setBusy(null);
    }
  }

  async function copyLink(row: WaitlistRow) {
    const link = sessionStorage.getItem(`csc_waitlist_link_${row.id}`);
    if (!link) {
      toast.info("For security the link is only shown right after sending. Send a new link to copy it.");
      return;
    }
    await navigator.clipboard.writeText(link);
    toast.success("Payment link copied.");
  }

  return (
    <section className="grid gap-3">
      <div>
        <h2 className="text-lg font-semibold text-brand-ink">Waitlist ({rows.length})</h2>
        <p className="text-sm text-brand-muted">
          People who asked for a seat after registration closed. Call them first. When they confirm, press <strong>Send payment link</strong>: they get it by email and WhatsApp, pay online, and receive their pass automatically.
        </p>
      </div>
      {rows.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-brand-border bg-white p-5 text-sm text-brand-muted">No one is on the waitlist yet.</p>
      ) : (
        <div className="grid gap-2">
          {rows.map((row) => (
            <div key={row.id} className="flex flex-col gap-3 rounded-2xl border border-brand-border bg-white p-4 text-sm shadow-xs lg:flex-row lg:items-center lg:justify-between">
              <div className="flex min-w-0 flex-col gap-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold text-brand-ink">{row.fullName}</span>
                  <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ${statusTone[row.status]}`}>{statusLabel[row.status]}</span>
                </div>
                <span className="break-all text-xs text-brand-secondary">
                  {row.email} · <a href={`tel:${row.whatsapp.replace(/[^\d+]/g, "")}`} className="underline">{row.whatsapp}</a>
                  {row.organization ? ` · ${row.organization}` : ""}
                </span>
                {row.notes ? <span className="text-xs text-brand-muted">Note: {row.notes}</span> : null}
                <span className="text-xs text-brand-muted">
                  Joined {formatIst(row.joinedAt)}
                  {row.invitedAt ? ` · Link sent ${formatIst(row.invitedAt)}` : ""}
                  {row.status === "invited" && row.inviteExpiresAt ? ` · Expires ${formatIst(row.inviteExpiresAt)}` : ""}
                </span>
              </div>
              {canManage && row.status !== "paid" ? (
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    size="sm"
                    disabled={busy !== null}
                    onClick={() => void act(row, "send_payment_link")}
                    className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-brand-ink px-3 text-xs font-semibold text-white hover:bg-brand-ink/90"
                  >
                    {busy === `${row.id}:send_payment_link` ? <Loader2 className="size-3.5 animate-spin" /> : <Send className="size-3.5" />}
                    {row.status === "waiting" ? "Send payment link" : "Resend payment link"}
                  </Button>
                  {row.status === "invited" ? (
                    <Button type="button" variant="outline" size="sm" disabled={busy !== null} onClick={() => void copyLink(row)} className="inline-flex h-9 items-center gap-1.5 rounded-xl px-3 text-xs font-semibold">
                      <Copy className="size-3.5" /> Copy link
                    </Button>
                  ) : null}
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={busy !== null}
                    onClick={() => void act(row, "remove")}
                    className="inline-flex h-9 items-center gap-1.5 rounded-xl px-3 text-xs font-semibold text-red-700 hover:bg-red-50"
                  >
                    {busy === `${row.id}:remove` ? <Loader2 className="size-3.5 animate-spin" /> : <Trash2 className="size-3.5" />}
                    Remove
                  </Button>
                </div>
              ) : null}
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
