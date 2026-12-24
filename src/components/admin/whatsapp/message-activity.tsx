"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, ArrowDownLeft, Ban, CheckCircle2, Clock, Loader2, RotateCw, Search } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { cn } from "cn";
import { errorText, jsonInit, requestJson } from "@/lib/client/request";
import { formatDateTime } from "@/lib/format";
import { messageLabel } from "@/lib/whatsapp/message-labels";

export interface ActivityItem {
  id: string;
  /** "+91 98765 43210", or a note when the person hides the number. */
  person: string;
  type: string | null;
  status: string;
  at: string;
  reason: string | null;
}

type State = "received" | "sent" | "waiting" | "failed" | "stopped";
type Filter = "all" | Exclude<State, "stopped">;

function stateOf(item: ActivityItem): State {
  if (item.type === "inbound_user_message") return "received";
  if (item.status === "delivered" || item.status === "accepted_by_gateway") return "sent";
  if (item.status === "failed") return "failed";
  return item.status === "cancelled" ? "stopped" : "waiting";
}

const BADGE: Record<State, { icon: typeof Clock; color: string }> = {
  received: { icon: ArrowDownLeft, color: "bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-300" },
  sent: { icon: CheckCircle2, color: "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300" },
  waiting: { icon: Clock, color: "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300" },
  failed: { icon: AlertTriangle, color: "bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300" },
  stopped: { icon: Ban, color: "bg-zinc-200 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300" },
};

const TABS: { key: Filter; label: string; active: string }[] = [
  { key: "all", label: "All", active: "bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900" },
  { key: "received", label: "Received", active: "bg-blue-600 text-white" },
  { key: "sent", label: "Sent", active: "bg-emerald-600 text-white" },
  { key: "waiting", label: "Waiting", active: "bg-amber-600 text-white" },
  { key: "failed", label: "Failed", active: "bg-red-600 text-white" },
];

/** Messages received and sent on the WhatsApp number, newest first. */
export function MessageActivity({ items, failedToLoad, className }: { items: ActivityItem[]; failedToLoad: boolean; className?: string }) {
  const router = useRouter();
  const [filter, setFilter] = useState<Filter>("all");
  const [search, setSearch] = useState("");
  /** The message that is being sent again, or "all". */
  const [busy, setBusy] = useState<string | null>(null);

  const rows = useMemo(() => items.map((item) => ({ ...item, state: stateOf(item), label: messageLabel(item.type) })), [items]);
  const count = (key: Filter) => (key === "all" ? rows.length : rows.filter((r) => r.state === key).length);
  const wanted = search.trim().toLowerCase();
  const digits = wanted.replace(/\D/g, "");
  const shown = rows.filter(
    (r) =>
      (filter === "all" || r.state === filter) &&
      (!wanted || r.label.toLowerCase().includes(wanted) || (digits.length > 2 && r.person.replace(/\D/g, "").includes(digits))),
  );
  const failed = count("failed");

  async function sendAgain(id: string) {
    setBusy(id);
    try {
      const result = await requestJson<{ message?: string }>(
        "/api/admin/whatsapp/retry-outbox",
        jsonInit("POST", id === "all" ? { retryAllFailed: true } : { messageId: id }),
        "The message could not be sent. Please try again.",
      );
      toast.success(result.message ?? "Finished.");
    } catch (error) {
      toast.error(errorText(error, "The message could not be sent. Please try again."), { duration: 10_000 });
    } finally {
      setBusy(null);
      router.refresh();
    }
  }

  return (
    <section aria-labelledby="message-activity-title" className={cn("flex min-h-0 flex-col overflow-hidden rounded-xl border border-zinc-200 bg-white shadow-sm dark:border-zinc-800 dark:bg-zinc-900", className)}>
      <div className="flex flex-col justify-between gap-4 border-b border-zinc-100 p-5 sm:flex-row sm:items-center dark:border-zinc-800">
        <div>
          <h3 id="message-activity-title" className="text-base font-semibold text-zinc-900 dark:text-zinc-100">Recent WhatsApp Messages</h3>
          <p className="mt-0.5 text-xs text-zinc-500">
            Received and sent, newest first. Sent: WhatsApp accepted it. Delivered: it reached the phone.
          </p>
        </div>
        {failed > 0 ? (
          <Button size="sm" onClick={() => void sendAgain("all")} disabled={busy !== null} className="shrink-0 gap-1.5 bg-amber-600 text-xs text-white shadow-sm hover:bg-amber-700">
            {busy === "all" ? <Loader2 className="size-3.5 animate-spin" /> : <RotateCw className="size-3.5" />} Send all failed again ({failed})
          </Button>
        ) : null}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-100 bg-zinc-50/60 px-5 py-3 dark:border-zinc-800 dark:bg-zinc-800/30">
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Show messages">
          {TABS.map((tab) => (
            <button
              key={tab.key}
              type="button"
              aria-pressed={filter === tab.key}
              onClick={() => setFilter(tab.key)}
              className={cn(
                "rounded-lg px-2.5 py-1 text-xs font-medium transition",
                filter === tab.key
                  ? tab.active
                  : tab.key === "failed" && failed > 0
                    ? "font-semibold text-red-600 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950/40"
                    : "text-zinc-600 hover:bg-zinc-200/60 dark:text-zinc-400 dark:hover:bg-zinc-800",
              )}
            >
              {tab.label} ({count(tab.key)})
            </button>
          ))}
        </div>
        <div className="relative w-full sm:w-48">
          <Search aria-hidden="true" className="absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-zinc-400" />
          <input
            type="search"
            aria-label="Search by number or message type"
            placeholder="Number or type"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            className="w-full rounded-lg border border-zinc-200 bg-white py-1.5 pr-3 pl-8 text-xs text-zinc-900 placeholder:text-zinc-400 focus:ring-1 focus:ring-zinc-400 focus:outline-none dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100"
          />
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-auto overscroll-contain max-lg:max-h-[460px]">
        <table className="w-full text-left text-xs text-zinc-600 dark:text-zinc-300">
          <thead className="sticky top-0 z-10 bg-zinc-50 text-[11px] font-semibold tracking-wider text-zinc-500 uppercase dark:bg-zinc-800">
            <tr>
              <th scope="col" className="px-5 py-3 max-sm:hidden">Person</th>
              <th scope="col" className="px-5 py-3">Message</th>
              <th scope="col" className="px-5 py-3">Status</th>
              <th scope="col" className="px-5 py-3 max-sm:hidden">Time</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
            {shown.length === 0 ? (
              <tr>
                <td colSpan={4} className="px-5 py-10 text-center text-zinc-500">
                  {failedToLoad ? "The messages could not be loaded. Refresh the page to try again." : rows.length ? "No message matches this choice." : "No messages yet. New ones appear here by themselves."}
                </td>
              </tr>
            ) : (
              shown.map((row) => {
                const badge = BADGE[row.state];
                const text = { received: "Received", sent: row.status === "delivered" ? "Delivered" : "Sent", waiting: "Waiting", failed: "Failed", stopped: "Not sent" }[row.state];
                return (
                  <tr key={row.id} className="align-top hover:bg-zinc-50/50 dark:hover:bg-zinc-800/40">
                    <td className="px-5 py-3 font-medium whitespace-nowrap text-zinc-900 tabular-nums max-sm:hidden dark:text-zinc-100">{row.person}</td>
                    <td className="px-5 py-3 font-medium text-zinc-700 dark:text-zinc-300">
                      {row.label}
                      <span className="mt-0.5 block font-normal text-zinc-500 tabular-nums sm:hidden">{row.person}</span>
                      {row.reason && (row.state === "failed" || row.state === "stopped") ? <span className="mt-0.5 block font-normal text-zinc-500">{row.reason}</span> : null}
                    </td>
                    <td className="px-5 py-3 whitespace-nowrap">
                      <span className={cn("inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-semibold", badge.color)}>
                        <badge.icon aria-hidden="true" className="size-3" /> {text}
                      </span>
                      <span className="mt-1 block text-[11px] text-zinc-500 sm:hidden">{formatDateTime(row.at)}</span>
                      {row.state === "failed" ? (
                        <Button size="sm" variant="outline" onClick={() => void sendAgain(row.id)} disabled={busy !== null} className="mt-1.5 flex h-7 gap-1 border-red-200 px-2 text-[11px] text-red-700 hover:bg-red-50 dark:border-red-900 dark:text-red-400">
                          {busy === row.id ? <Loader2 className="size-3 animate-spin" /> : <RotateCw className="size-3" />} Send again
                        </Button>
                      ) : null}
                    </td>
                    <td className="px-5 py-3 whitespace-nowrap text-zinc-500 max-sm:hidden">{formatDateTime(row.at)}</td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}
