"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { ExternalLink, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { errorText, jsonInit, requestJson } from "@/lib/client/request";

/** The team's WhatsApp group. Every administrator can join; only the Super Admin changes the link. */
export function TeamGroupCard({ link, canEdit }: { link: string | null; canEdit: boolean }) {
  const router = useRouter();
  const [value, setValue] = React.useState(link ?? "");
  const [busy, setBusy] = React.useState(false);

  async function save(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    const failed = "The link could not be saved. Please try again.";
    try {
      const saved = await requestJson<{ link: string | null }>("/api/admin/team-group", jsonInit("PUT", { link: value }), failed);
      setValue(saved.link ?? "");
      toast.success(saved.link ? "The link was saved." : "The link was removed.");
      router.refresh();
    } catch (error) {
      toast.error(errorText(error, failed));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="flex flex-col gap-4 rounded-2xl bg-brand-white p-6 ring-1 ring-brand-border">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="min-w-0">
          <h2 className="text-sm font-semibold text-brand-ink">Team WhatsApp group</h2>
          <p className="mt-1 max-w-prose text-sm leading-relaxed text-brand-secondary">
            {link ? "Only administrators see this link. Please do not pass it on: whoever has it can join the group." : "No link is saved yet."}
          </p>
        </div>
        {link ? (
          <Button variant="outline" render={<a href={link} target="_blank" rel="noopener noreferrer" />}>
            <ExternalLink className="size-4" aria-hidden /> Open the Group
          </Button>
        ) : null}
      </div>
      {canEdit ? (
        <form onSubmit={save} className="flex flex-col gap-3 border-t border-brand-border pt-4 sm:flex-row sm:items-end">
          <label className="flex min-w-0 flex-1 flex-col gap-1.5 text-xs font-medium text-brand-ink">
            Invite link
            <Input value={value} onChange={(e) => setValue(e.target.value)} placeholder="https://chat.whatsapp.com/..." inputMode="url" autoComplete="off" />
          </label>
          <Button type="submit" disabled={busy || value.trim() === (link ?? "")}>{busy ? <Loader2 className="size-4 animate-spin" aria-hidden /> : null}Save Link</Button>
        </form>
      ) : null}
    </section>
  );
}
