"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Check, Loader2, RotateCcw, Send } from "lucide-react";
import { toast } from "sonner";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import { ASSIGNABLE_ROLES, permissionLabels, roleDescriptions, roleLabels, rolePermissions, type AdminRole } from "@/lib/admin/permissions";
import { errorText, jsonInit, requestJson } from "@/lib/client/request";
import { formatDateTime } from "@/lib/format";
import type { TeamAccessRow } from "@/lib/team/access";

const FAILED = "The invitation could not be sent. Please try again.";

/** The addresses of the core team with a role that is already chosen. An invitation goes out only with a click on Send. */
export function TeamAccess({ rows, isDemo }: { rows: TeamAccessRow[] | null; isDemo: boolean }) {
  return (
    <section className="rounded-2xl bg-white p-5 ring-1 ring-brand-border sm:p-7">
      <h2 className="text-lg font-semibold text-brand-ink">Invitations for the core team</h2>
      <p className="mt-1 max-w-prose text-sm leading-6 text-brand-secondary">These are the addresses of the contact page. A role that fits the work is already chosen, and you can change it. Nobody gets an email or access before you press Send.</p>
      {rows
        ? <ul className="mt-3 divide-y divide-brand-border/70">{rows.map((row) => <Person key={`${row.email}:${row.state.kind}`} row={row} isDemo={isDemo} />)}</ul>
        : <p role="alert" className="mt-3 rounded-xl bg-amber-50 p-4 text-sm text-amber-950">The invitations could not be loaded. Please reload the page.</p>}
    </section>
  );
}

function Person({ row, isDemo }: { row: TeamAccessRow; isDemo: boolean }) {
  const router = useRouter();
  const { state } = row;
  const pending = state.kind === "invited" || state.kind === "undelivered";
  const [role, setRole] = React.useState<(typeof ASSIGNABLE_ROLES)[number]>(row.role);
  const [busy, setBusy] = React.useState<"send" | "revoke" | null>(null);
  const shown: AdminRole = pending ? state.role : state.kind === "member" ? state.roles[0] : role;

  async function run(what: "send" | "revoke") {
    setBusy(what);
    try {
      if (pending) await requestJson(`/api/admin/invitations/${state.invitationId}`, jsonInit("POST", { action: what === "revoke" ? "revoke" : "resend" }), FAILED);
      else await requestJson("/api/admin/invitations", jsonInit("POST", { email: row.email, role, fullName: row.name }), FAILED);
      toast.success(what === "revoke" ? `The invitation to ${row.email} is withdrawn.` : `The invitation was sent to ${row.email}.`);
    } catch (error) {
      toast.error(errorText(error, FAILED));
    } finally {
      setBusy(null);
      router.refresh();
    }
  }

  return (
    <li className="grid gap-x-6 gap-y-3 py-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)] lg:items-center">
      <div className="min-w-0">
        <p className="font-semibold break-words text-brand-ink">{row.name} <span className="font-normal text-brand-secondary">{row.position}</span></p>
        <p className="text-sm break-all text-brand-secondary">{row.email}</p>
        <details className="mt-1">
          <summary className="w-fit cursor-pointer text-xs font-semibold text-brand-ink underline underline-offset-4">What {roleLabels[shown]} may do</summary>
          <p className="mt-2 text-sm text-brand-secondary">{roleDescriptions[shown]}</p>
          <ul className="mt-2 grid gap-1 text-sm text-brand-ink sm:grid-cols-2">{rolePermissions[shown].map((permission) => <li key={permission} className="flex items-start gap-2"><Check className="mt-0.5 size-4 shrink-0 text-emerald-600" aria-hidden />{permissionLabels[permission]}</li>)}</ul>
        </details>
      </div>
      <div className="flex flex-wrap items-center gap-2 lg:justify-end">
        {state.kind === "member" ? (
          <p className="flex items-center gap-2 text-sm font-medium text-emerald-800"><Check className="size-4" aria-hidden />Has access as {state.roles.map((one) => roleLabels[one]).join(", ")}</p>
        ) : pending ? (
          <>
            <p className={cn("basis-full text-sm lg:text-right", state.kind === "undelivered" ? "text-red-800" : "text-brand-secondary")}>
              {state.kind === "undelivered" ? "The email did not arrive. Please check the address and send it again." : `Invited as ${roleLabels[state.role]}. The link works until ${formatDateTime(state.expiresAt)}.`}
            </p>
            <Button type="button" variant="outline" className="h-10 px-4" disabled={busy !== null || isDemo} onClick={() => void run("send")}>{busy === "send" ? <Loader2 className="animate-spin" aria-hidden /> : <RotateCcw aria-hidden />}Send Again</Button>
            <Button type="button" variant="destructive" className="h-10 px-4" disabled={busy !== null || isDemo} onClick={() => void run("revoke")}>{busy === "revoke" ? <Loader2 className="animate-spin" aria-hidden /> : null}Withdraw</Button>
          </>
        ) : (
          <>
            {state.kind === "expired" ? <p className="basis-full text-sm text-amber-800 lg:text-right">The last invitation has expired.</p> : null}
            <label className="sr-only" htmlFor={`team-role-${row.email}`}>Role for {row.email}</label>
            <select id={`team-role-${row.email}`} value={role} disabled={busy !== null} onChange={(event) => setRole(event.target.value as typeof role)} className="h-10 min-w-0 flex-1 rounded-lg border border-brand-border bg-white px-3 text-sm text-brand-ink focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/50 lg:max-w-60">
              {ASSIGNABLE_ROLES.map((id) => <option key={id} value={id}>{roleLabels[id]}</option>)}
            </select>
            <Button type="button" className="h-10 min-w-24 px-4" disabled={busy !== null || isDemo} onClick={() => void run("send")}>{busy === "send" ? <Loader2 className="animate-spin" aria-hidden /> : <Send aria-hidden />}Send</Button>
          </>
        )}
      </div>
    </li>
  );
}
