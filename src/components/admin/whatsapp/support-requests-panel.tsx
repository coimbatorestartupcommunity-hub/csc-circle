"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Check, CheckCheck, ChevronDown, CircleAlert, Loader2, RotateCcw, Send, Trash2, UserPlus } from "lucide-react";
import { toast } from "sonner";
import { ContactEditor } from "@/components/admin/partner-contacts";
import { Reserved } from "@/components/admin/reserved";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "cn";
import { errorText, jsonInit, requestJson } from "@/lib/client/request";
import { formatDateTime } from "@/lib/format";
import type { SupportMessage, SupportRequest } from "@/lib/services/support-requests";
import { SUPPORT_REPLY_LIMIT } from "@/lib/whatsapp/message-labels";

type Action = "reply" | "done" | "reopen" | "delete";

/** Requests that people sent with "/support" on WhatsApp. Answers written here go to their WhatsApp chat. */
export function SupportRequestsPanel({
  data,
  className,
}: {
  /** Null when the requests could not be read. */
  data: { requests: SupportRequest[]; openCount: number } | null;
  className?: string;
}) {
  const [tab, setTab] = useState<"open" | "done">("open");
  const open = data?.requests.filter((r) => !r.done) ?? [];
  const done = data?.requests.filter((r) => r.done) ?? [];
  const shown = tab === "open" ? open : done;

  return (
    <section
      aria-labelledby="support-requests-title"
      className={cn("flex min-h-0 flex-col rounded-xl border border-zinc-200 bg-white shadow-sm dark:border-zinc-800 dark:bg-zinc-900", className)}
    >
      <div className="border-b border-zinc-100 p-5 pb-3 dark:border-zinc-800">
        <div className="flex items-center justify-between gap-2">
          <h3 id="support-requests-title" className="text-base font-semibold text-zinc-900 dark:text-zinc-100">Escalated Support Requests</h3>
          {data && data.openCount > 0 ? (
            <span className="shrink-0 rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-800">{data.openCount} open</span>
          ) : null}
        </div>
        <p className="mt-0.5 text-xs text-zinc-500">People who asked for an organiser with /support on WhatsApp. Your answer goes to their chat.</p>
        <div className="mt-3 flex gap-1.5" role="group" aria-label="Show requests">
          {(["open", "done"] as const).map((key) => (
            <button
              key={key}
              type="button"
              aria-pressed={tab === key}
              onClick={() => setTab(key)}
              className={cn(
                "rounded-lg px-2.5 py-1 text-xs font-medium transition",
                tab === key ? "bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900" : "text-zinc-600 hover:bg-zinc-200/60 dark:text-zinc-400 dark:hover:bg-zinc-800",
              )}
            >
              {key === "open" ? `Open (${data?.openCount ?? 0})` : `Done (${done.length})`}
            </button>
          ))}
        </div>
      </div>
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain p-4 max-lg:max-h-[480px]">
        {!data ? (
          <p role="alert" className="py-6 text-center text-xs text-red-700 dark:text-red-400">The requests could not be loaded. Refresh the page to try again.</p>
        ) : shown.length === 0 ? (
          <p className="py-6 text-center text-xs text-zinc-500">
            {tab === "open" ? "No open requests. New ones appear here by themselves." : "Nothing here yet. Requests you mark as done move here."}
          </p>
        ) : (
          shown.map((request) => <RequestCard key={request.id} request={request} />)
        )}
      </div>
    </section>
  );
}

function RequestCard({ request }: { request: SupportRequest }) {
  const router = useRouter();
  const [expanded, setExpanded] = useState(false);
  const [answer, setAnswer] = useState("");
  const [busy, setBusy] = useState<Action | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [adding, setAdding] = useState(false);
  const last = request.messages.at(-1);
  const who = request.name ?? request.sender;

  async function run(action: Action) {
    setBusy(action);
    try {
      const result = await requestJson<{ message?: string }>(
        "/api/admin/whatsapp/support-requests",
        jsonInit("POST", action === "reply" ? { action, id: request.id, text: answer } : { action, id: request.id }),
        "This could not be completed. Please try again.",
      );
      toast.success(result.message ?? "Saved.");
      if (action === "reply") setAnswer("");
      router.refresh();
    } catch (error) {
      toast.error(errorText(error, "This could not be completed. Please try again."), { duration: 10_000 });
    } finally {
      setBusy(null);
      setConfirming(false);
    }
  }

  return (
    <article className="rounded-lg border border-zinc-200 bg-zinc-50/60 dark:border-zinc-800 dark:bg-zinc-800/40">
      <button type="button" aria-expanded={expanded} onClick={() => setExpanded((v) => !v)} className="flex w-full items-start gap-2 rounded-lg p-3 text-left">
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-semibold text-zinc-900 dark:text-zinc-100">{who}</span>
          {request.name ? <span className="block text-[11px] text-zinc-500">{request.sender}</span> : null}
          <span className={cn("mt-1 block text-xs text-zinc-600 dark:text-zinc-400", expanded ? "hidden" : "line-clamp-2 break-words")}>
            {last ? `${last.from === "team" ? "You: " : ""}${last.text}` : "Asked for an organiser. No details written yet."}
          </span>
        </span>
        <span className="flex shrink-0 flex-col items-end gap-1">
          <span className="text-[11px] text-zinc-500">{formatDateTime(request.updatedAt)}</span>
          <ChevronDown aria-hidden="true" className={cn("size-4 text-zinc-400 transition-transform", expanded && "rotate-180")} />
        </span>
      </button>

      {expanded ? (
        <div className="space-y-3 border-t border-zinc-200 p-3 dark:border-zinc-700">
          <p className="text-[11px] text-zinc-500">Asked for support on {formatDateTime(request.createdAt)}</p>
          {request.messages.length ? (
            <ol className="space-y-2">{request.messages.map((message, i) => <Bubble key={`${message.at}-${i}`} message={message} />)}</ol>
          ) : (
            <p className="text-xs text-zinc-600 dark:text-zinc-400">No details written yet.</p>
          )}

          {request.done ? null : (
            <form
              onSubmit={(event) => {
                event.preventDefault();
                void run("reply");
              }}
              className="space-y-1.5"
            >
              <label htmlFor={`answer-${request.id}`} className="text-xs font-medium text-zinc-700 dark:text-zinc-300">Your answer on WhatsApp</label>
              <Textarea
                id={`answer-${request.id}`}
                value={answer}
                onChange={(event) => setAnswer(event.target.value)}
                maxLength={SUPPORT_REPLY_LIMIT}
                rows={3}
                disabled={busy !== null}
                className="bg-white text-sm dark:bg-zinc-900"
              />
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] text-zinc-500">{answer.length}/{SUPPORT_REPLY_LIMIT}</span>
                <Button type="submit" size="sm" disabled={busy !== null || !answer.trim()} className="h-8 gap-1.5 text-xs">
                  {busy === "reply" ? <Loader2 className="size-3.5 animate-spin" /> : <Send className="size-3.5" />} Send answer
                </Button>
              </div>
            </form>
          )}

          <div className="flex flex-wrap items-center gap-2 border-t border-zinc-200 pt-3 dark:border-zinc-700">
            <Button type="button" size="sm" variant="outline" disabled={busy !== null} onClick={() => void run(request.done ? "reopen" : "done")} className="h-8 gap-1.5 text-xs">
              {busy === "done" || busy === "reopen" ? <Loader2 className="size-3.5 animate-spin" /> : request.done ? <RotateCcw className="size-3.5" /> : <Check className="size-3.5" />}
              {request.done ? "Reopen" : "Mark as done"}
            </Button>
            <Button type="button" size="sm" variant="outline" disabled={busy !== null} onClick={() => setAdding(true)} className="h-8 gap-1.5 text-xs">
              <UserPlus className="size-3.5" /> Add to Partner Contacts
            </Button>
            {confirming ? (
              <>
                <Button type="button" size="sm" variant="destructive" disabled={busy !== null} onClick={() => void run("delete")} className="h-8 text-xs">
                  {busy === "delete" ? <Loader2 className="size-3.5 animate-spin" /> : "Delete for good"}
                </Button>
                <Button type="button" size="sm" variant="ghost" disabled={busy !== null} onClick={() => setConfirming(false)} className="h-8 text-xs">Cancel</Button>
              </>
            ) : (
              <Reserved permission="records.delete" what="Deleting a support request">
                <Button type="button" size="sm" variant="ghost" disabled={busy !== null} onClick={() => setConfirming(true)} className="h-8 gap-1.5 text-xs text-rose-700 hover:bg-rose-50 hover:text-rose-800">
                  <Trash2 className="size-3.5" /> Delete
                </Button>
              </Reserved>
            )}
          </div>
        </div>
      ) : null}

      <Dialog open={adding} onOpenChange={setAdding}>
        <DialogContent className="max-h-[calc(100dvh-2rem)] gap-0 overflow-y-auto p-0 sm:max-w-3xl">
          {adding ? (
            <ContactEditor
              contact={null}
              start={{
                name: request.name ?? "",
                phone: /^[\d+\s]+$/.test(request.sender) ? request.sender : "",
                about: request.messages.filter((message) => message.from === "person").map((message) => message.text).join(" ").replace(/\s+/g, " ").slice(0, 500),
                priority: true,
                state: "answered",
                nextStep: "Answer the message on WhatsApp",
              }}
              isDemo={false}
              onSaved={() => setAdding(false)}
            />
          ) : null}
        </DialogContent>
      </Dialog>
    </article>
  );
}

const DELIVERY = {
  sent: { text: "Sent", icon: Check, color: "text-zinc-500" },
  delivered: { text: "Delivered", icon: CheckCheck, color: "text-emerald-700 dark:text-emerald-400" },
  failed: { text: "Not delivered", icon: CircleAlert, color: "text-red-700 dark:text-red-400" },
} as const;

function Bubble({ message }: { message: SupportMessage }) {
  const team = message.from === "team";
  const state = message.delivery ? DELIVERY[message.delivery] : null;
  return (
    <li className={cn("max-w-[92%] rounded-lg px-3 py-2", team ? "ml-auto bg-emerald-50 dark:bg-emerald-950/40" : "border border-zinc-200 bg-white dark:border-zinc-700 dark:bg-zinc-900")}>
      <p className="whitespace-pre-wrap break-words text-xs text-zinc-800 dark:text-zinc-200">{message.text}</p>
      <p className="mt-1 flex flex-wrap items-center gap-x-1.5 text-[10px] text-zinc-500">
        <span>{team ? `${message.by ?? "Organiser"}, ` : ""}{formatDateTime(message.at)}</span>
        {state ? <span className={cn("inline-flex items-center gap-0.5 font-medium", state.color)}><state.icon aria-hidden="true" className="size-3" /> {state.text}</span> : null}
      </p>
    </li>
  );
}
