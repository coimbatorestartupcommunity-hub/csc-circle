"use client";

import * as React from "react";
import Link from "next/link";
import { CheckCircle2, Clock, Loader2, Lock, Mail, RefreshCw, Ticket } from "lucide-react";
import { toast } from "sonner";
import { EmailCodeForm } from "@/components/auth/email-code-form";
import { RegistrationForm } from "@/components/events/registration-form";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { apiFetch, errorText, jsonInit, requestJson } from "@/lib/client/request";
import { checkInNotice, isPaidEvent, registeredNotice, registrationHeading, type RegistrationStatusAnswer } from "@/lib/events/registration-copy";
import { formatDateTime } from "@/lib/format";
import { greetingName } from "@/lib/greeting-name";
import type { EventRecord } from "@/types";

export type WaitlistInvite = { token: string; fullName: string; email: string; whatsapp: string; organization: string; expiresAt: string };

const inviteStorageKey = (slug: string) => `csc_waitlist_invite_${slug}`;
const card = "rounded-2xl bg-brand-white p-5 ring-1 ring-brand-border sm:p-6";

/** A link that offers a seat from the waitlist (?invite=…). This tab remembers it, because signing in with Google drops it from the address. */
async function loadInvite(event: EventRecord): Promise<{ invite: WaitlistInvite | null; error: string | null }> {
  const fromUrl = new URLSearchParams(window.location.search).get("invite");
  let token = fromUrl;
  try {
    token ??= sessionStorage.getItem(inviteStorageKey(event.slug));
  } catch {}
  if (!token) return { invite: null, error: null };
  try {
    const response = await apiFetch(`/api/events/waitlist-invite?token=${encodeURIComponent(token)}&event=${encodeURIComponent(event.id)}`, { cache: "no-store" });
    const body = await response.json();
    if (response.ok && body.ok) {
      try { sessionStorage.setItem(inviteStorageKey(event.slug), token); } catch {}
      return { invite: { token, ...body.invite }, error: null };
    }
    try { sessionStorage.removeItem(inviteStorageKey(event.slug)); } catch {}
    return { invite: null, error: fromUrl ? body.error || "This waitlist link is invalid or has expired." : null };
  } catch {
    return { invite: null, error: fromUrl ? "We could not check your waitlist link. Please refresh the page." : null };
  }
}

/** Everything about registering for one event: the form, the pass of somebody who is registered, a full event, and the waitlist. */
export function EventRegistration({ event }: { event: EventRecord }) {
  const [status, setStatus] = React.useState<RegistrationStatusAnswer | "failed" | null>(null);
  const [offer, setOffer] = React.useState<{ invite: WaitlistInvite | null; error: string | null }>({ invite: null, error: null });
  const [attempt, setAttempt] = React.useState(0);

  React.useEffect(() => {
    let active = true;
    const loadStatus = requestJson<RegistrationStatusAnswer>(`/api/events/${encodeURIComponent(event.id)}/registration-status`, { cache: "no-store" }, "The registration status could not be loaded.");
    Promise.all([loadStatus.catch(() => "failed" as const), loadInvite(event)]).then(([nextStatus, nextOffer]) => {
      if (!active) return;
      setOffer(nextOffer);
      setStatus(nextStatus);
    });
    return () => { active = false; };
  }, [event, attempt]);

  if (!status) {
    return <div className={`${card} flex min-h-28 items-center justify-center gap-2 text-sm text-brand-secondary`} role="status"><Loader2 className="size-4 animate-spin" /> Checking your registration…</div>;
  }
  if (status === "failed") {
    return (
      <div className={`${card} flex flex-col items-start gap-3 text-sm text-brand-secondary`} role="alert">
        We could not check the registration for this event. Please try again.
        <Button type="button" variant="outline" className="gap-2" onClick={() => { setStatus(null); setAttempt((current) => current + 1); }}><RefreshCw className="size-4" /> Try again</Button>
      </div>
    );
  }

  if (status.registered) {
    const notice = registeredNotice(status.registered.state);
    return (
      <section className={card} aria-live="polite">
        <div className="flex items-start gap-3">
          {status.registered.state === "pass" ? <CheckCircle2 className="mt-0.5 size-5 shrink-0 text-brand-accent" aria-hidden /> : <Clock className="mt-0.5 size-5 shrink-0 text-amber-600" aria-hidden />}
          <div>
            <h4 className="font-semibold text-brand-ink">{notice.title}</h4>
            <p className="mt-1 text-sm leading-relaxed text-brand-secondary">{notice.text}</p>
            {status.registered.state === "pass" ? <p className="mt-1 text-xs leading-relaxed text-brand-muted">{checkInNotice(event)}</p> : null}
          </div>
        </div>
        {status.registered.passHref ? (
          <Link href={status.registered.passHref} className="mt-4 inline-flex min-h-11 items-center justify-center gap-2 rounded-lg bg-brand-ink px-4 py-2 text-sm font-semibold text-brand-white transition-colors hover:bg-brand-ink/90 focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/50">
            <Ticket className="size-4" /> View and download your event pass
          </Link>
        ) : null}
      </section>
    );
  }

  const full = status.seatsLeft === 0;
  const invite = offer.invite;
  if (event.registrationState !== "open" && !invite) return <NoRegistration event={event} reason={event.registrationState === "coming-soon" ? "soon" : "closed"} inviteError={offer.error} />;
  if (full) return <NoRegistration event={event} reason="full" inviteError={invite ? "The seat that was offered to you has been taken. You are still on the waitlist." : offer.error} />;

  if (status.signedIn && !status.email) {
    return (
      <section className={card}>
        <div className="flex items-start gap-3">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-brand-cloud text-brand-accent"><Mail className="size-5" aria-hidden /></span>
          <div>
            <h4 className="font-semibold text-brand-ink">Add your email address to register</h4>
            <p className="mt-1 text-sm leading-relaxed text-brand-secondary">You signed in with your mobile number. Your entry pass and the updates about this event are sent by email.</p>
          </div>
        </div>
        <div className="mt-5">
          {/* A full page load, because the browser may now be signed in to an account the person already had. */}
          <EmailCodeForm idPrefix="register" onDone={(result) => window.location.assign(result.signedIn ? `/events/${event.slug}` : `/login?next=${encodeURIComponent(`/events/${event.slug}`)}`)} />
        </div>
      </section>
    );
  }

  const heading = registrationHeading(event);
  return (
    <div className="flex flex-col gap-4">
      {invite ? (
        <div className="rounded-2xl bg-emerald-50 p-4 text-sm text-emerald-900 ring-1 ring-emerald-200">
          <p className="font-semibold">Your seat from the waitlist is ready, {greetingName(invite.fullName)}.</p>
          <p className="mt-1 text-emerald-800">
            Complete your registration{isPaidEvent(event) ? " and payment" : ""} below to confirm it. Please sign in with <strong className="break-all">{invite.email}</strong>. This link works until {formatDateTime(invite.expiresAt)} IST.
          </p>
        </div>
      ) : null}
      <div>
        <h4 className="text-xl font-bold text-brand-ink">{heading.title}</h4>
        <p className="mt-1 text-sm text-brand-secondary">{heading.text}</p>
        {status.seatsLeft !== null && status.seatsLeft <= 10 ? <p className="mt-2 text-sm font-semibold text-amber-700">Only {status.seatsLeft} {status.seatsLeft === 1 ? "seat" : "seats"} left</p> : null}
      </div>
      <RegistrationForm event={event} accountEmail={status.email} seatsLeft={status.seatsLeft} waitlistInvite={invite} />
    </div>
  );
}

const NO_REGISTRATION = {
  closed: { badge: "Registration closed", title: "Registration for this event is closed", text: "We are no longer accepting new registrations. If you have already registered, your entry pass is still valid." },
  full: { badge: "Sold out", title: "All seats for this event are taken", text: "If you have already registered, your entry pass is valid." },
  soon: { badge: "Opening soon", title: "Registration opens soon", text: "Please check this page again, or follow our WhatsApp community for the announcement." },
} as const;

function NoRegistration({ event, reason, inviteError }: { event: EventRecord; reason: keyof typeof NO_REGISTRATION; inviteError: string | null }) {
  const text = NO_REGISTRATION[reason];
  return (
    <div className={`${card} flex flex-col gap-3`}>
      <span className="inline-flex w-fit items-center gap-1.5 rounded-full bg-brand-cloud px-3 py-1 text-xs font-semibold text-brand-secondary">
        <Lock className="size-3" aria-hidden /> {text.badge}
      </span>
      <h4 className="text-lg font-bold text-brand-ink">{text.title}</h4>
      {inviteError ? <p className="rounded-xl bg-red-50 p-3 text-sm text-red-800 ring-1 ring-red-200" role="alert">{inviteError}</p> : null}
      <p className="text-sm leading-relaxed whitespace-pre-line text-brand-secondary">{(reason !== "soon" && event.specialInstructions) || text.text}</p>
      {reason !== "soon" && event.allowWaitlist ? <WaitlistForm event={event} /> : null}
    </div>
  );
}

function WaitlistForm({ event }: { event: EventRecord }) {
  const paid = isPaidEvent(event);
  const [saving, setSaving] = React.useState(false);
  const [done, setDone] = React.useState<"joined" | "already" | null>(null);
  const [form, setForm] = React.useState({ fullName: "", email: "", whatsapp: "", organization: "", notes: "" });
  const set = (key: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setForm((f) => ({ ...f, [key]: e.target.value }));

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      const result = await requestJson<{ alreadyListed?: boolean }>(
        `/api/events/${encodeURIComponent(event.id)}/waitlist`,
        jsonInit("POST", { ...form, organization: form.organization || undefined, notes: form.notes || undefined }),
        "We could not add you to the waitlist. Please try again.",
      );
      setDone(result.alreadyListed ? "already" : "joined");
    } catch (error) {
      toast.error(errorText(error, "We could not add you to the waitlist. Please try again."));
    } finally {
      setSaving(false);
    }
  }

  if (done) {
    return (
      <div className="flex items-start gap-3 rounded-xl bg-emerald-50 p-4 text-sm text-emerald-900 ring-1 ring-emerald-200" aria-live="polite">
        <CheckCircle2 className="mt-0.5 size-5 shrink-0 text-emerald-600" />
        <div>
          <p className="font-semibold">{done === "already" ? "You are already on the waitlist." : "You are on the waitlist."}</p>
          <p className="mt-1 text-emerald-800">If a seat becomes free, our team sends a {paid ? "payment link" : "registration link"} to your email and WhatsApp.{paid ? " No payment is needed now." : ""}</p>
        </div>
      </div>
    );
  }

  return (
    <form onSubmit={(e) => void submit(e)} className="mt-2 grid gap-3 rounded-xl bg-brand-cloud/60 p-4 ring-1 ring-brand-border">
      <div>
        <h5 className="font-semibold text-brand-ink">Join the waitlist</h5>
        <p className="text-xs text-brand-muted">{paid ? "No payment now. " : ""}We will contact you if a seat becomes free.</p>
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
