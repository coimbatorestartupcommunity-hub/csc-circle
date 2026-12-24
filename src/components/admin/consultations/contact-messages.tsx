"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, Loader2, MessageCircle, Phone, RotateCcw, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Reserved } from "@/components/admin/reserved";
import { Button } from "@/components/ui/button";
import { errorText, jsonInit, requestJson } from "@/lib/client/request";
import { formatDateTime } from "@/lib/format";
import { displayPhone } from "@/lib/phone/key";
import type { ContactMessage } from "@/lib/services/contact-messages";

type Action = "answered" | "reopen" | "delete";

/** The messages sent with the form on the contact page. */
export function ContactMessages({ messages }: { messages: ContactMessage[] }) {
  const router = useRouter();
  const [busy, setBusy] = React.useState<string | null>(null);

  async function run(message: ContactMessage, action: Action) {
    if (action === "delete" && !window.confirm(`Delete the message from ${message.name} for good?`)) return;
    setBusy(message.id);
    try {
      await requestJson("/api/admin/contact-messages", jsonInit("POST", { id: message.id, action }), "The change could not be saved. Please try again.");
      toast.success(action === "delete" ? "Message deleted." : action === "answered" ? "Marked as answered." : "Opened again.");
      router.refresh();
    } catch (error) {
      toast.error(errorText(error, "The change could not be saved. Please try again."));
    } finally {
      setBusy(null);
    }
  }

  if (messages.length === 0) {
    return <p className="rounded-2xl border border-brand-border bg-white p-8 text-center text-sm text-brand-muted">No messages yet. Everything sent with the form on the contact page appears here.</p>;
  }

  return (
    <ul className="grid gap-3 lg:grid-cols-2">
      {messages.map((message) => {
        const digits = message.phone.replace(/\D/g, "");
        return (
          <li key={message.id} className="flex h-full min-w-0 flex-col gap-3 rounded-2xl border border-brand-border bg-white p-5">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="break-words font-bold text-brand-ink">{message.name}</p>
                <p className="text-xs text-brand-muted">{displayPhone(message.phone)} · {formatDateTime(message.createdAt)}</p>
              </div>
              <span className={`rounded-full px-2.5 py-1 text-[11px] font-semibold ring-1 ${message.handledAt ? "bg-emerald-50 text-emerald-800 ring-emerald-200" : "bg-amber-50 text-amber-900 ring-amber-200"}`}>
                {message.handledAt ? "Answered" : "Open"}
              </span>
            </div>
            <p className="flex-1 whitespace-pre-wrap break-words text-sm leading-relaxed text-brand-secondary">{message.message || "No message was written. The person asks to be contacted."}</p>
            <div className="flex flex-wrap gap-2 border-t border-brand-border/60 pt-3">
              {message.whatsappConsent ? (
                <Button size="sm" variant="outline" render={<a href={`https://wa.me/${digits}`} target="_blank" rel="noreferrer" />} className="gap-1.5">
                  <MessageCircle className="size-3.5" aria-hidden /> WhatsApp
                </Button>
              ) : null}
              <Button size="sm" variant="outline" render={<a href={`tel:+${digits}`} />} className="gap-1.5">
                <Phone className="size-3.5" aria-hidden /> Call
              </Button>
              <Button size="sm" variant="outline" disabled={busy !== null} onClick={() => void run(message, message.handledAt ? "reopen" : "answered")} className="gap-1.5">
                {busy === message.id ? <Loader2 className="size-3.5 animate-spin" aria-hidden /> : message.handledAt ? <RotateCcw className="size-3.5" aria-hidden /> : <CheckCircle2 className="size-3.5" aria-hidden />}
                {message.handledAt ? "Open Again" : "Mark as Answered"}
              </Button>
              <Reserved permission="records.delete" what="Deleting a contact message">
                <Button size="sm" variant="ghost" disabled={busy !== null} onClick={() => void run(message, "delete")} className="gap-1.5 text-red-700 hover:bg-red-50 hover:text-red-800">
                  <Trash2 className="size-3.5" aria-hidden /> Delete
                </Button>
              </Reserved>
            </div>
          </li>
        );
      })}
    </ul>
  );
}
