"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { CalendarX2, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { errorText, jsonInit, requestJson } from "@/lib/client/request";

/** Cancel an upcoming event and tell everyone who registered. The event name must be typed, because this cannot be undone. */
export function CancelEventButton({ eventId, title }: { eventId: string; title: string }) {
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const router = useRouter();

  async function cancelEvent() {
    setBusy(true);
    try {
      const result = await requestJson<{ registrations: number }>(
        `/api/admin/events/${eventId}/cancel`,
        jsonInit("POST", { confirmTitle: typed }),
        "The event could not be cancelled. Please try again.",
      );
      toast.success(`The event is cancelled. ${result.registrations} registration${result.registrations === 1 ? "" : "s"} cancelled, and the messages are being sent.`);
      setOpen(false);
      router.refresh();
    } catch (error) {
      toast.error(errorText(error, "The event could not be cancelled. Please try again."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="rounded-2xl border border-red-200 bg-white p-5 sm:p-6">
      <h2 className="text-base font-semibold text-brand-ink">Cancel this event</h2>
      <p className="mt-1 max-w-2xl text-sm leading-6 text-brand-muted">
        The event leaves the website, all active registrations are cancelled, and everyone who registered is told by email and
        WhatsApp. This cannot be undone. Refunds are not automatic: please make them in the Cashfree dashboard.
      </p>
      {open ? (
        <div className="mt-4 flex max-w-xl flex-col gap-3">
          <label className="text-sm font-medium text-brand-ink" htmlFor="cancel-event-title">
            Type the event name to confirm: <span className="font-semibold">{title}</span>
          </label>
          <input
            id="cancel-event-title"
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            autoComplete="off"
            className="h-10 w-full rounded-xl border border-brand-border bg-white px-3 text-sm text-brand-ink"
          />
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="destructive" disabled={busy || typed.trim() !== title.trim()} onClick={() => void cancelEvent()} className="gap-1.5">
              {busy ? <Loader2 className="size-4 animate-spin" /> : <CalendarX2 className="size-4" />}
              {busy ? "Cancelling…" : "Cancel event and notify everyone"}
            </Button>
            <Button type="button" variant="outline" disabled={busy} onClick={() => { setOpen(false); setTyped(""); }}>Keep the event</Button>
          </div>
        </div>
      ) : (
        <Button type="button" variant="outline" onClick={() => setOpen(true)} className="mt-4 gap-1.5 border-red-200 text-red-700 hover:bg-red-50">
          <CalendarX2 className="size-4" /> Cancel event
        </Button>
      )}
    </section>
  );
}
