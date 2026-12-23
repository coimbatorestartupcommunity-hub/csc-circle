"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Eye, EyeOff, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { apiFetch } from "@/lib/client/request";

/** Hide a published event from the public site, or show a hidden one again. Registrations and passes are never touched. */
export function EventVisibilityButton({ eventId, title, status }: { eventId: string; title: string; status: string }) {
  const [busy, setBusy] = useState(false);
  const router = useRouter();
  const isHidden = status === "archived";
  if (status !== "published" && !isHidden) return null; // drafts are already private

  async function toggle() {
    const message = isHidden
      ? `Show "${title}" on the public site again?`
      : `Hide "${title}" from the public site?\n\nIt will disappear from the events page and registration will close. Existing registrations and passes are not affected. You can show it again at any time.`;
    if (!window.confirm(message)) return;
    setBusy(true);
    try {
      const response = await apiFetch(`/api/admin/events/${eventId}/visibility`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ visible: isHidden }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || "Could not change the event visibility.");
      toast.success(isHidden ? "The event is visible on the public site again." : "The event is now hidden from the public site.");
      router.refresh();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not change the event visibility.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      disabled={busy}
      onClick={() => void toggle()}
      aria-label={isHidden ? `Show ${title} on the public site` : `Hide ${title} from the public site`}
      className="inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-xl border border-brand-border bg-white px-3 text-xs font-semibold text-brand-ink shadow-2xs"
    >
      {busy ? <Loader2 className="size-3.5 animate-spin" /> : isHidden ? <Eye className="size-3.5" /> : <EyeOff className="size-3.5" />}
      {busy ? "Saving…" : isHidden ? "Show" : "Hide"}
    </Button>
  );
}
