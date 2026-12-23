"use client";

import { greetingName } from "@/lib/greeting-name";
import * as React from "react";
import { CheckCircle2, Loader2, Lock } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { PaidEventRegistration } from "@/components/events/paid-event-registration";
import type { EventRecord } from "@/types";
import { apiFetch } from "@/lib/client/request";

export type WaitlistInvite = { token: string; fullName: string; email: string; whatsapp: string; organization: string; expiresAt: string };

const inviteStorageKey = (slug: string) => `csc_waitlist_invite_${slug}`;

/**
 * Shown once registration is closed.
 * - A person with a valid waitlist payment link (?invite=...) gets the normal checkout, pre-filled.
 * - Otherwise: the admin's special instructions, and a waitlist form when "Allow waitlist" is on.
 */
export function ClosedRegistration({ event }: { event: EventRecord }) {
  const [invite, setInvite] = React.useState<WaitlistInvite | null>(null);
  const [checking, setChecking] = React.useState(true);
  const [inviteError, setInviteError] = React.useState<string | null>(null);

  React.useEffect(() => {
    let active = true;
    // The token survives the Google sign-in round trip in localStorage, because the return URL drops it.
    const fromUrl = new URLSearchParams(window.location.search).get("invite");
    const token = fromUrl || localStorage.getItem(inviteStorageKey(event.slug));
    if (!token) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- nothing to check, render the closed notice
      setChecking(false);
      return;
    }
    apiFetch(`/api/events/waitlist-invite?token=${encodeURIComponent(token)}&event=${encodeURIComponent(event.id)}`, { cache: "no-store" })
      .then(async (response) => {
        const body = await response.json().catch(() => ({}));
        if (!active) return;
        if (response.ok && body.ok) {
          localStorage.setItem(inviteStorageKey(event.slug), token);
          setInvite({ token, ...body.invite });
        } else {
          localStorage.removeItem(inviteStorageKey(event.slug));
          if (fromUrl) setInviteError(body.error || "This payment link is invalid or has expired.");
        }
      })
      .catch(() => { if (active && fromUrl) setInviteError("We could not check your payment link. Please refresh the page."); })
      .finally(() => { if (active) setChecking(false); });
    return () => { active = false; };
  }, [event.id, event.slug]);

  if (checking) {
    return (
      <div className="border-t border-brand-border pt-6">
        <div className="flex min-h-28 items-center justify-center gap-2 rounded-2xl bg-brand-white p-6 text-sm text-brand-secondary ring-1 ring-brand-border" role="status">
          <Loader2 className="size-4 animate-spin" /> Checking registration…
        </div>
      </div>
    );
  }

  if (invite) {
    return (
      <div className="border-t border-brand-border pt-6">
        <div className="mb-4 rounded-2xl bg-emerald-50 p-4 text-sm text-emerald-900 ring-1 ring-emerald-200">
          <p className="font-semibold">Your seat from the waitlist is ready, {greetingName(invite.fullName)}.</p>
          <p className="mt-1 text-emerald-800">
            Complete your registration and payment below to confirm it. Please sign in with <strong>{invite.email}</strong>. This link works until{" "}
            {new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "long", hour: "numeric", minute: "2-digit" }).format(new Date(invite.expiresAt))} IST.
          </p>
        </div>
        <PaidEventRegistration event={event} waitlistInvite={invite} />
      </div>
    );
  }

  return (
    <div className="border-t border-brand-border pt-6">
      <div className="flex flex-col gap-3 rounded-2xl bg-brand-white p-5 ring-1 ring-brand-border sm:p-6">
        <span className="inline-flex w-fit items-center gap-1.5 rounded-full bg-brand-cloud px-3 py-1 text-xs font-semibold text-brand-secondary">
          <Lock className="size-3" /> Registration closed
        </span>
        <h4 className="text-lg font-bold text-brand-ink">Registration for this event is closed</h4>
        {inviteError ? <p className="rounded-xl bg-red-50 p-3 text-sm text-red-800 ring-1 ring-red-200" role="alert">{inviteError}</p> : null}
        {event.specialInstructions ? (
          <p className="whitespace-pre-line text-sm leading-relaxed text-brand-secondary">{event.specialInstructions}</p>
        ) : (
          <p className="text-sm text-brand-secondary">
            We are no longer accepting new registrations. If you have already registered, your entry pass is still valid. Please bring it to the venue for check-in.
          </p>
        )}
        {event.allowWaitlist ? <WaitlistForm event={event} /> : null}
      </div>
    </div>
  );
}

function WaitlistForm({ event }: { event: EventRecord }) {
  const [saving, setSaving] = React.useState(false);
  const [done, setDone] = React.useState<"joined" | "already" | null>(null);
  const [form, setForm] = React.useState({ fullName: "", email: "", whatsapp: "", organization: "", notes: "" });
  const set = (key: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setForm((f) => ({ ...f, [key]: e.target.value }));

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      const response = await apiFetch(`/api/events/${encodeURIComponent(event.id)}/waitlist`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...form, organization: form.organization || undefined, notes: form.notes || undefined }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok || !result.ok) throw new Error(result.error || "We could not add you to the waitlist.");
      setDone(result.alreadyListed ? "already" : "joined");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "We could not add you to the waitlist.");
    } finally {
      setSaving(false);
    }
  }

  if (done) {
    return (
      <div className="flex items-start gap-3 rounded-xl bg-emerald-50 p-4 text-sm text-emerald-900 ring-1 ring-emerald-200" aria-live="polite">
        <CheckCircle2 className="mt-0.5 size-5 shrink-0" />
        <div>
          <p className="font-semibold">{done === "already" ? "You are already on the waitlist." : "You are on the waitlist!"}</p>
          <p className="mt-1 text-emerald-800">If a seat becomes available, our team will call you and send a payment link to your email and WhatsApp. No payment is needed now.</p>
        </div>
      </div>
    );
  }

  return (
    <form onSubmit={(e) => void submit(e)} className="mt-2 grid gap-3 rounded-xl bg-brand-cloud/60 p-4 ring-1 ring-brand-border">
      <div>
        <h5 className="font-semibold text-brand-ink">Join the waitlist</h5>
        <p className="text-xs text-brand-muted">No payment now. We will contact you if a seat opens up.</p>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="grid gap-1 text-xs font-medium text-brand-secondary">Full name *<Input required minLength={2} maxLength={100} autoComplete="name" value={form.fullName} onChange={set("fullName")} /></label>
        <label className="grid gap-1 text-xs font-medium text-brand-secondary">Email *<Input required type="email" maxLength={254} autoComplete="email" value={form.email} onChange={set("email")} /></label>
        <label className="grid gap-1 text-xs font-medium text-brand-secondary">WhatsApp number *<Input required type="tel" inputMode="tel" pattern="^\+?[0-9][0-9\s()\-]{7,18}$" maxLength={20} autoComplete="tel" placeholder="98765 43210" value={form.whatsapp} onChange={set("whatsapp")} /></label>
        <label className="grid gap-1 text-xs font-medium text-brand-secondary">Startup or company (optional)<Input maxLength={120} autoComplete="organization" value={form.organization} onChange={set("organization")} /></label>
      </div>
      <label className="grid gap-1 text-xs font-medium text-brand-secondary">Anything we should know? (optional)<Textarea rows={2} maxLength={500} value={form.notes} onChange={set("notes")} /></label>
      <Button type="submit" disabled={saving} className="h-11 w-full sm:w-fit sm:px-6">
        {saving ? <Loader2 className="size-4 animate-spin" /> : null}
        {saving ? "Joining…" : "Join the waitlist"}
      </Button>
    </form>
  );
}
