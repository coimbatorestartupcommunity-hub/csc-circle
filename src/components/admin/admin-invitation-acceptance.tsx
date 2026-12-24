"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { cn } from "cn";
import { Check, Loader2, LockKeyhole, ShieldCheck } from "lucide-react";
import { BrandLogo } from "@/components/layout/brand-logo";
import { Button } from "@/components/ui/button";
import { permissionLabels, RESERVED_PERMISSIONS, roleDescriptions, roleLabels, rolePermissions, SUPER_ADMIN, type AdminRole } from "@/lib/admin/permissions";
import { errorText, requestJson } from "@/lib/client/request";

interface Invitation {
  role: AdminRole;
  expiresAt: string;
}

const STEPS = ["Role", "Permissions", "Activate"] as const;
const UUID = /^[0-9a-f-]{36}$/i;
const UNAVAILABLE = "This invitation is no longer valid. It was already used, withdrawn or has expired. Please ask for a new one.";

const expiry = (iso: string) => `${new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "long", year: "numeric", hour: "numeric", minute: "2-digit", hour12: true, timeZone: "Asia/Kolkata" }).replace(/[\u202f\u00a0]/g, " ")} (India time)`;

function Progress({ step }: { step: number }) {
  return (
    <ol className="grid grid-cols-3 gap-2" aria-label="Steps">
      {STEPS.map((label, i) => (
        <li key={label} aria-current={i === step ? "step" : undefined} className="flex min-w-0 flex-col gap-2">
          <span className={cn("h-1.5 rounded-full", i <= step ? "bg-brand-ink" : "bg-brand-border")} aria-hidden />
          <span className={cn("text-xs leading-4 sm:text-sm", i === step ? "font-semibold text-brand-ink" : "text-brand-muted")}>{i + 1}. {label}</span>
        </li>
      ))}
    </ol>
  );
}

/** The invited person reads their role, then their permissions, and activates the access in the last step. */
export function AdminInvitationAcceptance() {
  const router = useRouter();
  const [invitation, setInvitation] = React.useState<Invitation | null>(null);
  const [invitationId, setInvitationId] = React.useState<string | null>(null);
  const [account, setAccount] = React.useState<{ signedIn: boolean; email: string | null }>({ signedIn: false, email: null });
  const [state, setState] = React.useState<"loading" | "open" | "sign-in" | "unavailable" | "active">("loading");
  const [step, setStep] = React.useState(0);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [teamGroup, setTeamGroup] = React.useState<string | null>(null);
  const heading = React.useRef<HTMLHeadingElement>(null);

  React.useEffect(() => {
    let active = true;
    const query = new URLSearchParams(window.location.search);
    const token = query.get("token") ?? new URLSearchParams(window.location.hash.slice(1)).get("token");
    const id = UUID.test(query.get("invitationId") ?? "") ? query.get("invitationId") : null;
    const wanted = Number(query.get("step"));
    // The single-use token must not stay in the address, the history or a shared link.
    query.delete("token");
    window.history.replaceState(null, "", window.location.pathname + (query.size ? `?${query}` : ""));
    void (async () => {
      try {
        if (token) {
          await requestJson("/api/admin/invitations/exchange", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token }), cache: "no-store" }, UNAVAILABLE);
        }
        const found = await requestJson<{ invitation: Invitation | null; authenticated: boolean; email?: string | null }>(`/api/admin/invitations/accept${id ? `?invitationId=${id}` : ""}`, { cache: "no-store" }, UNAVAILABLE);
        if (!active) return;
        setInvitationId(id);
        setAccount({ signedIn: found.authenticated, email: found.email ?? null });
        if (found.invitation) {
          setInvitation(found.invitation);
          // Someone who comes back from signing in continues where they were.
          if (found.authenticated && wanted === 3) setStep(2);
          setState("open");
        } else setState(id && !found.authenticated ? "sign-in" : "unavailable");
      } catch (cause) {
        if (!active) return;
        setError(errorText(cause, UNAVAILABLE));
        setState("unavailable");
      }
    })();
    return () => { active = false; };
  }, []);

  function go(next: number) {
    setError(null);
    setStep(next);
    requestAnimationFrame(() => heading.current?.focus());
  }

  async function activate() {
    setBusy(true);
    setError(null);
    const failed = "Your access could not be activated. Please try again.";
    try {
      const done = await requestJson<{ teamGroup?: string | null }>("/api/admin/invitations/accept", { method: "POST", cache: "no-store", ...(invitationId ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify({ invitationId }) } : {}) }, failed);
      setTeamGroup(done.teamGroup ?? null);
      setState("active");
      router.refresh();
    } catch (cause) {
      setError(errorText(cause, failed));
    } finally {
      setBusy(false);
    }
  }

  const back = `/admin/accept-invitation?${new URLSearchParams({ ...(invitationId ? { invitationId } : {}), step: "3" })}`;
  const signIn = `/login?next=${encodeURIComponent(back)}`;
  const signUp = `/signup?next=${encodeURIComponent(back)}`;
  const title = "text-2xl font-bold tracking-tight text-balance text-brand-ink outline-none sm:text-3xl";
  const wide = "h-12 w-full";

  return (
    <section className="flex flex-col gap-8 rounded-3xl bg-white p-6 ring-1 ring-brand-border sm:p-10">
      <div className="flex justify-center"><BrandLogo /></div>

      {state === "loading" ? <div className="flex justify-center py-10"><Loader2 className="size-6 animate-spin text-brand-ink" aria-label="Loading the invitation" /></div> : null}

      {state === "sign-in" ? (
        <div className="flex flex-col gap-6 text-center">
          <div className="flex flex-col gap-3">
            <h1 className={title}>Sign in to see your invitation</h1>
            <p className="leading-7 text-pretty text-brand-secondary">Please use the account with the email address that was invited.</p>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <Button render={<Link href={signIn} />} className={wide}>Sign In</Button>
            <Button variant="outline" render={<Link href={signUp} />} className={wide}>Create an Account</Button>
          </div>
        </div>
      ) : null}

      {state === "unavailable" ? (
        <div className="flex flex-col gap-6 text-center">
          <div className="flex flex-col gap-3">
            <h1 className={title}>This invitation cannot be opened</h1>
            <p role="alert" className="leading-7 text-pretty text-brand-secondary">{error ?? UNAVAILABLE}</p>
          </div>
          <Button variant="outline" render={<Link href="/" />} className={wide}>Go to the Home Page</Button>
        </div>
      ) : null}

      {state === "open" && invitation ? (
        <>
          <Progress step={step} />

          {step === 0 ? (
            <div className="flex flex-col gap-6">
              <div className="flex flex-col gap-3">
                <h1 ref={heading} tabIndex={-1} className={title}>You are invited to the CSC Circle administration team</h1>
                <p className="leading-7 text-pretty text-brand-secondary">Coimbatore Startup Community would like to give you access to the admin area of its website.</p>
              </div>
              <dl className="rounded-2xl bg-brand-cloud p-5">
                <dt className="text-sm text-brand-muted">Your role</dt>
                <dd className="mt-1 text-xl font-bold text-brand-ink">{roleLabels[invitation.role]}</dd>
                <dd className="mt-1 leading-7 text-brand-secondary">{roleDescriptions[invitation.role]}</dd>
                <dt className="mt-4 border-t border-brand-border pt-4 text-sm text-brand-muted">Valid until</dt>
                <dd className="mt-1 font-medium text-brand-ink">{expiry(invitation.expiresAt)}</dd>
              </dl>
              <Button className={wide} onClick={() => go(1)}>Next</Button>
            </div>
          ) : null}

          {step === 1 ? (
            <div className="flex flex-col gap-6">
              <div className="flex flex-col gap-3">
                <h1 ref={heading} tabIndex={-1} className={title}>What you may do as {roleLabels[invitation.role]}</h1>
                <p className="leading-7 text-pretty text-brand-secondary">Please read this before you continue.</p>
              </div>
              <ul className="grid gap-x-6 gap-y-3 rounded-2xl bg-brand-cloud p-5 sm:grid-cols-2">
                {rolePermissions[invitation.role].map((permission) => <li key={permission} className="flex items-start gap-2.5 text-sm leading-6 text-brand-ink"><Check className="mt-1 size-4 shrink-0 text-emerald-600" aria-hidden />{permissionLabels[permission]}</li>)}
              </ul>
              <div className="rounded-2xl p-5 ring-1 ring-brand-border">
                <h2 className="font-semibold text-brand-ink">Reserved for {SUPER_ADMIN.name}</h2>
                <p className="mt-1 text-sm leading-6 text-pretty text-brand-secondary">Only he, as {SUPER_ADMIN.title}, can do this. You can ask him when you need it.</p>
                <ul className="mt-4 grid gap-x-6 gap-y-3 sm:grid-cols-2">
                  {RESERVED_PERMISSIONS.map((permission) => <li key={permission} className="flex items-start gap-2.5 text-sm leading-6 text-brand-secondary"><LockKeyhole className="mt-1 size-4 shrink-0 text-brand-muted" aria-hidden />{permissionLabels[permission]}</li>)}
                </ul>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <Button variant="outline" className={wide} onClick={() => go(0)}>Back</Button>
                <Button className={wide} onClick={() => go(2)}>OK, Next</Button>
              </div>
            </div>
          ) : null}

          {step === 2 ? (
            <div className="flex flex-col gap-6">
              <div className="flex flex-col gap-3">
                <h1 ref={heading} tabIndex={-1} className={title}>Activate your access</h1>
                <p className="leading-7 text-pretty text-brand-secondary">
                  {account.signedIn
                    ? "Your access starts as soon as you press the button. Every change you make is recorded with your name."
                    : "Sign in with the email address that was invited. After that you can activate your access here."}
                </p>
              </div>
              <dl className="grid gap-4 rounded-2xl bg-brand-cloud p-5 sm:grid-cols-2">
                <div><dt className="text-sm text-brand-muted">Role</dt><dd className="mt-1 font-semibold text-brand-ink">{roleLabels[invitation.role]}</dd></div>
                <div className="min-w-0"><dt className="text-sm text-brand-muted">Account</dt><dd className="mt-1 font-semibold break-all text-brand-ink">{account.signedIn ? account.email ?? "Signed in" : "Not signed in yet"}</dd></div>
              </dl>
              {error ? <p role="alert" className="rounded-2xl bg-red-50 p-4 text-sm leading-6 text-red-800">{error} <Link href={signIn} className="font-semibold underline underline-offset-4">Sign in with another account</Link></p> : null}
              {account.signedIn ? (
                <div className="grid grid-cols-2 gap-3">
                  <Button variant="outline" className={wide} disabled={busy} onClick={() => go(1)}>Back</Button>
                  <Button className={wide} disabled={busy} onClick={() => void activate()}>{busy ? <Loader2 className="size-4 animate-spin" aria-hidden /> : null}Activate</Button>
                </div>
              ) : (
                <div className="grid gap-3 sm:grid-cols-3">
                  <Button variant="outline" className={wide} onClick={() => go(1)}>Back</Button>
                  <Button variant="outline" render={<Link href={signUp} />} className={wide}>Create an Account</Button>
                  <Button render={<Link href={signIn} />} className={wide}>Sign In</Button>
                </div>
              )}
              <p className="text-sm leading-6 text-pretty text-brand-muted">Do you not know who invited you? Then do not activate it, and tell us through the contact page.</p>
            </div>
          ) : null}
        </>
      ) : null}

      {state === "active" && invitation ? (
        <div className="flex flex-col items-center gap-6 text-center">
          <span className="flex size-14 items-center justify-center rounded-full bg-emerald-50 text-emerald-700"><ShieldCheck className="size-7" aria-hidden /></span>
          <div className="flex flex-col gap-3">
            <h1 className={title}>Your access is active</h1>
            <p role="status" className="leading-7 text-pretty text-brand-secondary">You now have the role {roleLabels[invitation.role]} in the CSC Circle administration team.</p>
          </div>
          {teamGroup ? (
            <div className="flex w-full flex-col gap-4 rounded-2xl bg-brand-cloud p-5">
              <div>
                <h2 className="font-semibold text-brand-ink">Join the team on WhatsApp</h2>
                <p className="mt-1 text-sm leading-6 text-pretty text-brand-secondary">This group is only for the team. Please do not pass the link on.</p>
              </div>
              <Button render={<a href={teamGroup} target="_blank" rel="noopener noreferrer" />} className={wide}>Open the Team Group</Button>
            </div>
          ) : null}
          <div className="grid w-full gap-3 sm:grid-cols-2">
            <Button variant="outline" render={<Link href="/profile/account" />} className={wide}>Open My Profile</Button>
            <Button render={<Link href="/admin" />} className={wide}>Open the Admin Dashboard</Button>
          </div>
        </div>
      ) : null}
    </section>
  );
}
