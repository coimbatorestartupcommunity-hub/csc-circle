"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Loader2, Monitor, Send, Smartphone } from "lucide-react";
import { cn } from "cn";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { errorText, jsonInit, requestJson } from "@/lib/client/request";

interface Item {
  id: string;
  group: string;
  label: string;
}

interface Selected extends Item {
  when: string;
  subject: string;
  /** Tickets, passes and payment emails go through Resend, everything else through Gmail. */
  resend: boolean;
  html: string;
}

/** Shows every email the site sends exactly as people receive it, and sends a test copy to the signed-in administrator. */
export function EmailStudio({ items, selected, canSend }: { items: Item[]; selected: Selected; canSend: boolean }) {
  const router = useRouter();
  const [loading, startLoading] = React.useTransition();
  const [width, setWidth] = React.useState<"desktop" | "mobile">("desktop");
  const [sending, setSending] = React.useState(false);
  const groups = [...new Set(items.map((item) => item.group))].map((name) => ({ name, items: items.filter((item) => item.group === name) }));

  function open(id: string) {
    if (id === selected.id) return;
    startLoading(() => router.replace(`/admin/studio?view=emails&email=${encodeURIComponent(id)}`, { scroll: false }));
  }

  async function sendTest() {
    setSending(true);
    try {
      const { to } = await requestJson<{ to: string }>("/api/admin/studio/test-email", jsonInit("POST", { email: selected.id }), "The test email could not be sent.");
      toast.success(`Test email sent to ${to}.`);
    } catch (error) {
      toast.error(errorText(error, "The test email could not be sent."));
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="grid min-w-0 gap-5 lg:h-[860px] lg:grid-cols-[300px_minmax(0,1fr)]">
      {/* Phones: one compact list box instead of a long list above the preview */}
      <label className="flex flex-col gap-1.5 lg:hidden">
        <span className="text-xs font-semibold text-brand-ink">Email</span>
        <select
          value={selected.id}
          onChange={(event) => open(event.target.value)}
          className="min-h-11 w-full rounded-xl border border-brand-border bg-white px-3 text-sm text-brand-ink outline-none focus-visible:ring-2 focus-visible:ring-brand-purple"
        >
          {groups.map((group) => (
            <optgroup key={group.name} label={group.name}>
              {group.items.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
            </optgroup>
          ))}
        </select>
      </label>

      <nav aria-label="Emails" className="hidden min-h-0 flex-col gap-4 overflow-y-auto rounded-2xl border border-brand-border bg-white p-3 lg:flex">
        {groups.map((group) => (
          <div key={group.name} className="flex flex-col gap-0.5">
            <p className="px-2.5 pb-1 text-[11px] font-bold text-brand-muted">{group.name}</p>
            {group.items.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => open(item.id)}
                aria-current={item.id === selected.id ? "true" : undefined}
                className={cn(
                  "rounded-lg px-2.5 py-2 text-left text-sm transition-colors focus-visible:outline-2 focus-visible:outline-brand-accent",
                  item.id === selected.id ? "bg-brand-ink font-semibold text-white" : "text-brand-secondary hover:bg-brand-cloud",
                )}
              >
                {item.label}
              </button>
            ))}
          </div>
        ))}
      </nav>

      <section aria-label={`${selected.label} preview`} className="flex min-h-0 min-w-0 flex-col overflow-hidden rounded-2xl border border-brand-border bg-white">
        <div className="flex flex-col gap-3 border-b border-brand-border p-4 sm:flex-row sm:items-start sm:justify-between">
          <dl className="grid min-w-0 gap-1 text-xs text-brand-secondary">
            <div><dt className="inline font-bold text-brand-ink">Subject: </dt><dd className="inline break-words">{selected.subject}</dd></div>
            <div><dt className="inline font-bold text-brand-ink">Sent: </dt><dd className="inline">{selected.when}</dd></div>
            <div><dt className="inline font-bold text-brand-ink">Sent with: </dt><dd className="inline">{selected.resend ? "Resend" : "Gmail"}</dd></div>
          </dl>
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <div role="group" aria-label="Preview size" className="flex rounded-xl bg-brand-cloud p-1 ring-1 ring-brand-border">
              {([["desktop", Monitor, "Computer"], ["mobile", Smartphone, "Phone"]] as const).map(([id, Icon, text]) => (
                <button
                  key={id}
                  type="button"
                  aria-pressed={width === id}
                  onClick={() => setWidth(id)}
                  className={cn("flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-xs font-semibold", width === id ? "bg-white text-brand-ink shadow-xs" : "text-brand-muted hover:text-brand-ink")}
                >
                  <Icon className="size-3.5" aria-hidden /> {text}
                </button>
              ))}
            </div>
            {canSend ? (
              <Button type="button" size="sm" variant="outline" className="h-10 gap-1.5" disabled={sending || loading} onClick={() => void sendTest()}>
                {sending ? <Loader2 className="size-3.5 animate-spin" aria-hidden /> : <Send className="size-3.5" aria-hidden />}
                {sending ? "Sending" : "Send Me a Test"}
              </Button>
            ) : null}
          </div>
        </div>
        <div className="relative flex h-[640px] justify-center bg-brand-cloud sm:p-3 lg:h-auto lg:min-h-0 lg:flex-1" aria-busy={loading}>
          {/* sandbox: the email is only shown. Scripts stay off and links open in a new tab. */}
          <iframe
            key={selected.id}
            srcDoc={selected.html}
            title={`${selected.label} email`}
            sandbox="allow-popups allow-popups-to-escape-sandbox"
            className={cn("h-full w-full border-brand-border bg-white transition-[max-width] sm:rounded-xl sm:border", width === "desktop" ? "max-w-[700px]" : "max-w-[375px]")}
          />
          {loading ? (
            <div role="status" className="absolute inset-0 grid place-items-center bg-white/70">
              <span className="flex items-center gap-2 text-sm font-medium text-brand-ink"><Loader2 className="size-4 animate-spin" aria-hidden /> Loading the email</span>
            </div>
          ) : null}
        </div>
      </section>
    </div>
  );
}
