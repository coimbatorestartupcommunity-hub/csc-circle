"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Check, Loader2, LockKeyhole, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import type { ActivityEntry } from "@/lib/admin/activity";
import type { Administrator } from "@/lib/admin/administrators";
import { ASSIGNABLE_ROLES, permissionLabels, RESERVED_PERMISSIONS, roleDescriptions, roleLabels, rolePermissions, SUPER_ADMIN, type AdminRole } from "@/lib/admin/permissions";
import { errorText, jsonInit, requestJson } from "@/lib/client/request";

const day = (iso: string) => new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" }).format(new Date(iso));
const CARD = "rounded-2xl bg-white p-5 ring-1 ring-brand-border sm:p-7";

function Person({ person }: { person: Administrator }) {
  const router = useRouter();
  const isOwner = person.roles.includes("super_admin");
  const current = person.roles.length === 1 ? person.roles[0] : "";
  const [role, setRole] = React.useState<string>(current);
  const [busy, setBusy] = React.useState<"change" | "remove" | null>(null);

  async function save(action: "change" | "remove") {
    if (action === "remove" && !window.confirm(`Take the administrator access away from ${person.name}? They keep their normal member account.`)) return;
    setBusy(action);
    const failed = "The change could not be saved. Please try again.";
    try {
      await requestJson("/api/admin/roles", jsonInit("POST", action === "change" ? { action, userId: person.userId, role } : { action, userId: person.userId }), failed);
      toast.success(action === "change" ? `${person.name} is now ${roleLabels[role as AdminRole]}.` : `${person.name} no longer has administrator access.`);
      router.refresh();
    } catch (error) {
      toast.error(errorText(error, failed));
    } finally {
      setBusy(null);
    }
  }

  return (
    <li className="grid gap-x-6 gap-y-3 py-4 md:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)] md:items-center">
      <div className="min-w-0">
        <p className="flex flex-wrap items-center gap-2 font-semibold break-words text-brand-ink">
          {person.name}
          <span className={isOwner ? "inline-flex items-center gap-1 rounded-full bg-brand-ink px-2.5 py-0.5 text-xs font-semibold text-brand-white" : "rounded-full bg-brand-cloud px-2.5 py-0.5 text-xs font-semibold text-brand-secondary"}>
            {isOwner ? <ShieldCheck className="size-3" aria-hidden /> : null}{person.roles.map((r) => roleLabels[r]).join(", ")}
          </span>
        </p>
        <p className="text-sm break-all text-brand-secondary">{person.email}</p>
        <p className="text-xs text-brand-muted">Role since {day(person.since)}{person.lastSignIn ? `, last sign-in ${day(person.lastSignIn)}` : ""}</p>
      </div>
      {isOwner ? (
        <p className="flex items-start gap-2 text-sm text-brand-secondary"><LockKeyhole className="mt-0.5 size-4 shrink-0" aria-hidden />Full access. Only one account can have it, and it cannot be changed or removed here.</p>
      ) : (
        <div className="flex flex-wrap items-center gap-2 md:justify-end">
          <label className="sr-only" htmlFor={`role-${person.userId}`}>Role of {person.name}</label>
          <select
            id={`role-${person.userId}`}
            value={role}
            disabled={busy !== null}
            onChange={(event) => setRole(event.target.value)}
            className="h-10 min-w-0 flex-1 basis-full rounded-lg border border-brand-border bg-white px-3 text-sm text-brand-ink focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-60 md:max-w-56 md:basis-auto"
          >
            {current ? null : <option value="" disabled>Several roles</option>}
            {ASSIGNABLE_ROLES.map((id) => <option key={id} value={id}>{roleLabels[id]}</option>)}
          </select>
          <Button type="button" className="h-10" disabled={busy !== null || !role || role === current} onClick={() => void save("change")}>{busy === "change" ? <Loader2 className="size-4 animate-spin" aria-hidden /> : null}Save</Button>
          <Button type="button" variant="outline" className="h-10 border-red-200 text-red-700 hover:bg-red-50 hover:text-red-800" disabled={busy !== null} onClick={() => void save("remove")}>{busy === "remove" ? <Loader2 className="size-4 animate-spin" aria-hidden /> : null}Remove access</Button>
        </div>
      )}
    </li>
  );
}

export function AdminRoleManager({ people, history, children }: { people: Administrator[] | null; history: ActivityEntry[]; children?: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-6">
      <section className={CARD}>
        <h2 className="text-lg font-semibold text-brand-ink">People with administrator access</h2>
        {people === null ? (
          <p role="alert" className="mt-3 rounded-xl bg-amber-50 p-4 text-sm text-amber-950">The list could not be loaded. Please reload the page.</p>
        ) : people.length ? (
          <ul className="mt-2 divide-y divide-brand-border/70">{people.map((person) => <Person key={`${person.userId}:${person.roles.join()}`} person={person} />)}</ul>
        ) : (
          <p className="py-6 text-sm text-brand-muted">Nobody has administrator access yet.</p>
        )}
      </section>

      {children}

      <section className={CARD}>
        <h2 className="text-lg font-semibold text-brand-ink">Reserved for the Super Admin</h2>
        <p className="mt-1 max-w-prose text-sm leading-6 text-brand-secondary">Only {SUPER_ADMIN.name}, {SUPER_ADMIN.title}, can do the following and open this page. Everyone else sees who can do it when they try.</p>
        <ul className="mt-4 grid gap-x-8 gap-y-2 sm:grid-cols-2">
          {RESERVED_PERMISSIONS.map((permission) => <li key={permission} className="flex items-start gap-2 text-sm text-brand-ink"><LockKeyhole className="mt-0.5 size-4 shrink-0 text-brand-muted" aria-hidden />{permissionLabels[permission]}</li>)}
        </ul>
      </section>

      <section className={CARD}>
        <h2 className="text-lg font-semibold text-brand-ink">What each role may do</h2>
        <div className="mt-4 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {ASSIGNABLE_ROLES.map((id) => (
            <article key={id} className="rounded-xl bg-brand-cloud p-4">
              <h3 className="font-semibold text-brand-ink">{roleLabels[id]}</h3>
              <p className="mt-0.5 text-sm leading-6 text-brand-secondary">{roleDescriptions[id]}</p>
              <ul className="mt-3 flex flex-col gap-1.5 text-sm text-brand-ink">
                {rolePermissions[id].map((permission) => <li key={permission} className="flex items-start gap-2"><Check className="mt-0.5 size-4 shrink-0 text-emerald-600" aria-hidden />{permissionLabels[permission]}</li>)}
              </ul>
            </article>
          ))}
        </div>
      </section>

      {history.length ? (
        <section className={CARD}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-lg font-semibold text-brand-ink">Latest access changes</h2>
            <Link href="/admin/audit-logs?show=access" className="text-sm font-semibold text-brand-ink underline underline-offset-4">Open the Activity Log</Link>
          </div>
          <ul className="mt-2 divide-y divide-brand-border/70">
            {history.map((entry) => (
              <li key={entry.id} className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-0.5 py-2.5 text-sm">
                <span className="min-w-0 break-words text-brand-ink"><strong className="font-semibold">{entry.who}</strong>: {entry.what}{entry.about ? `, ${entry.about}` : ""}{entry.details ? ` (${entry.details})` : ""}</span>
                <span className="text-xs text-brand-muted">{day(entry.at)}</span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
