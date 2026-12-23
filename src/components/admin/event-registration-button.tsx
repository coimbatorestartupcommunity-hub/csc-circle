"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Lock, LockOpen } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { apiFetch } from "@/lib/client/request";

/**
 * Close registration for an event, or open it again. This is separate from "Completed":
 * a closed event is still upcoming and visible, it just stops taking new registrations.
 */
export function EventRegistrationButton({
  eventId,
  title,
  status,
  registrationState,
  deadlinePassed = false,
  isCompleted = false,
}: {
  eventId: string;
  title: string;
  status: string;
  registrationState?: string;
  deadlinePassed?: boolean;
  isCompleted?: boolean;
}) {
  const [busy, setBusy] = useState(false);
  const router = useRouter();
  if (isCompleted || status !== "published") return null;

  const isClosed = registrationState === "closed" || (registrationState === "open" && deadlinePassed);

  async function toggle() {
    const message = isClosed
      ? `Open registration for "${title}" again?${deadlinePassed ? "\n\nThe registration deadline has passed, so it will be removed. Set a new one in Edit if you need it." : ""}`
      : `Close registration for "${title}"?\n\nThe event stays on the website, but nobody can register or pay. Existing registrations and passes are not affected. You can open registration again at any time.`;
    if (!window.confirm(message)) return;
    setBusy(true);
    try {
      const response = await apiFetch(`/api/admin/events/${eventId}/registration`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ open: isClosed }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || "Could not change registration for this event.");
      toast.success(isClosed ? "Registration is open again." : "Registration is now closed.");
      router.refresh();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not change registration for this event.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="inline-flex items-center gap-2">
      {isClosed ? (
        <span className="inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-xl bg-amber-50 px-3 text-xs font-semibold text-amber-800 ring-1 ring-amber-200/80 shadow-2xs">
          <Lock className="size-3.5" /> Closed
        </span>
      ) : null}
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={busy}
        onClick={() => void toggle()}
        aria-label={isClosed ? `Open registration for ${title}` : `Close registration for ${title}`}
        className="inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-xl border border-brand-border bg-white px-3 text-xs font-semibold text-brand-ink shadow-2xs transition hover:border-amber-500 hover:bg-amber-50/50 hover:text-amber-800"
      >
        {busy ? <Loader2 className="size-3.5 animate-spin" /> : isClosed ? <LockOpen className="size-3.5" /> : <Lock className="size-3.5" />}
        {busy ? "Saving…" : isClosed ? "Reopen registration" : "Close registration"}
      </Button>
    </div>
  );
}
