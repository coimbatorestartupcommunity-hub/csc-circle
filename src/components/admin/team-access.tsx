"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Check, Clock, Loader2, RotateCcw, Send } from "lucide-react";
import { toast } from "sonner";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { ASSIGNABLE_ROLES, permissionLabels, roleDescriptions, roleLabels, rolePermissions, type AdminRole } from "@/lib/admin/permissions";
import { errorText, jsonInit, requestJson } from "@/lib/client/request";
import { formatDateTime } from "@/lib/format";
import type { TeamAccessRow } from "@/lib/team/access";
import { fromIstInput } from "@/lib/time";

type Role = (typeof ASSIGNABLE_ROLES)[number];
const FAILED = "The invitation could not be sent. Please try again.";
const FIELD = "h-10 min-w-0 rounded-lg border border-brand-border bg-white px-3 text-sm text-brand-ink focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/50";
const canInvite = (row: TeamAccessRow) => row.state.kind === "ready" || row.state.kind === "expired";
const people = (count: number) => `${count} ${count === 1 ? "person" : "people"}`;

/** The addresses of the core team with a role that is already chosen. An invitation goes out only with a click. */
export function TeamAccess({ rows, suggestedTime, isDemo }: { rows: TeamAccessRow[] | null; /** Indian time, half an hour after the start of the next team meeting. */ suggestedTime: string; isDemo: boolean }) {
  const [roles, setRoles] = React.useState<Record<string, Role>>({});
  const roleOf = (row: TeamAccessRow) => roles[row.email] ?? row.role;
  const open = rows?.filter(canInvite) ?? [];

  return (
    <section className="rounded-2xl bg-white p-5 ring-1 ring-brand-border sm:p-7">
      <h2 className="text-lg font-semibold text-brand-ink">Invitations for the core team</h2>
      <p className="mt-1 max-w-prose text-sm leading-6 text-brand-secondary">These are the addresses of the contact page. A role that fits the work is already chosen, and you can change it. Nobody gets an email or access before you press Send.</p>
      {open.length > 1 ? <InviteAll people={open.map((row) => ({ email: row.email, name: row.name, role: roleOf(row) }))} suggestedTime={suggestedTime} isDemo={isDemo} /> : null}
      {rows
        ? <ul className="mt-3 divide-y divide-brand-border/70">{rows.map((row) => <Person key={`${row.email}:${row.state.kind}`} row={row} role={roleOf(row)} onRole={(role) => setRoles((all) => ({ ...all, [row.email]: role }))} isDemo={isDemo} />)}</ul>
        : <p role="alert" className="mt-3 rounded-xl bg-amber-50 p-4 text-sm text-amber-950">The invitations could not be loaded. Please reload the page.</p>}
    </section>
  );
}

function InviteAll({ people: list, suggestedTime, isDemo }: { people: { email: string; name: string; role: Role }[]; suggestedTime: string; isDemo: boolean }) {
  const router = useRouter();
  const [time, setTime] = React.useState(suggestedTime);
  const [asking, setAsking] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const when = time ? formatDateTime(new Date(fromIstInput(time)).toISOString()) : null;

  async function send() {
    setBusy(true);
    try {
      const { sent, failed } = await requestJson<{ sent: number; failed: { email: string }[] }>("/api/admin/invitations/team", jsonInit("POST", { sendAt: time || null, people: list.map(({ email, role }) => ({ email, role })) }), FAILED);
      if (failed.length) toast.error(`${people(sent)} invited. This did not work for: ${failed.map((one) => one.email).join(", ")}. Please press Send beside the address.`, { duration: 15_000 });
      else toast.success(when ? `Ready. ${people(sent)} will get the invitation on ${when}.` : `The invitation was sent to ${people(sent)}.`);
      setAsking(false);
    } catch (error) {
      toast.error(errorText(error, FAILED));
    } finally {
      setBusy(false);
      router.refresh();
    }
  }

  return (
    <div className="mt-4 flex flex-col gap-3 rounded-xl bg-brand-cloud p-4 sm:flex-row sm:items-end sm:justify-between">
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="team-invite-time">When should the emails arrive? (Indian time)</Label>
        <input id="team-invite-time" type="datetime-local" className={cn(FIELD, "sm:w-64")} value={time} onChange={(event) => setTime(event.target.value.slice(0, 16))} />
        <p className="text-xs text-brand-secondary">Leave it empty to send now. With a time, the emails go out by themselves.</p>
      </div>
      <Button type="button" className="h-10 px-4" disabled={isDemo} onClick={() => setAsking(true)}>{time ? <Clock aria-hidden /> : <Send aria-hidden />}Send All ({list.length})</Button>
      <Dialog open={asking} onOpenChange={(next) => { if (!busy) setAsking(next); }}>
        <DialogContent className="max-h-[calc(100dvh-2rem)] gap-0 overflow-y-auto p-0 sm:max-w-lg">
          <div className="flex flex-col gap-2 px-6 pt-6 pb-4">
            <DialogTitle className="pr-8 text-lg font-bold text-balance text-brand-ink">Invite {people(list.length)} as administrators?</DialogTitle>
            <DialogDescription className="text-sm leading-6 text-brand-secondary">{when ? `The emails arrive on ${when}. Until then you can withdraw each one.` : "The emails go out now."} Each link works for 72 hours, and only for its own address.</DialogDescription>
            <ul className="mt-1 divide-y divide-brand-border/70 text-sm">{list.map((person) => <li key={person.email} className="flex flex-wrap justify-between gap-x-4 py-2"><span className="min-w-0"><span className="font-medium text-brand-ink">{person.name}</span><span className="block text-xs break-all text-brand-secondary">{person.email}</span></span><span className="text-brand-ink">{roleLabels[person.role]}</span></li>)}</ul>
          </div>
          <div className="flex flex-col-reverse gap-2 border-t border-brand-border p-4 sm:flex-row sm:justify-end">
            <DialogClose disabled={busy} render={<Button variant="outline" className="h-10 px-4" />}>Go Back</DialogClose>
            <Button type="button" className="h-10 px-4" disabled={busy} onClick={() => void send()}>{busy ? <Loader2 className="animate-spin" aria-hidden /> : null}{when ? "Yes, Send at This Time" : "Yes, Send Now"}</Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function Person({ row, role, onRole, isDemo }: { row: TeamAccessRow; role: Role; onRole: (role: Role) => void; isDemo: boolean }) {
  const router = useRouter();
  const { state } = row;
  const pending = state.kind === "invited" || state.kind === "undelivered" || state.kind === "timed";
  const [busy, setBusy] = React.useState<"send" | "revoke" | null>(null);
  const shown: AdminRole = pending ? state.role : state.kind === "member" ? state.roles[0] : role;

  async function run(what: "send" | "revoke") {
    setBusy(what);
    try {
      if (pending) {
        const { note } = await requestJson<{ note?: string }>(`/api/admin/invitations/${state.invitationId}`, jsonInit("POST", { action: what === "revoke" ? "revoke" : "resend" }), FAILED);
        toast.success(note ?? (what === "revoke" ? `The invitation to ${row.email} is withdrawn.` : `The invitation was sent to ${row.email}.`));
      } else {
        await requestJson("/api/admin/invitations", jsonInit("POST", { email: row.email, role, fullName: row.name }), FAILED);
        toast.success(`The invitation was sent to ${row.email}.`);
      }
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
              {state.kind === "undelivered" ? "The email did not arrive. Please check the address and send it again."
                : state.kind === "timed" ? `The invitation as ${roleLabels[state.role]} arrives on ${formatDateTime(state.sendAt)}.`
                : `Invited as ${roleLabels[state.role]}. The link works until ${formatDateTime(state.expiresAt)}.`}
            </p>
            <Button type="button" variant="outline" className="h-10 px-4" disabled={busy !== null || isDemo} onClick={() => void run("send")}>{busy === "send" ? <Loader2 className="animate-spin" aria-hidden /> : state.kind === "timed" ? <Send aria-hidden /> : <RotateCcw aria-hidden />}{state.kind === "timed" ? "Send Now" : "Send Again"}</Button>
            <Button type="button" variant="destructive" className="h-10 px-4" disabled={busy !== null || isDemo} onClick={() => void run("revoke")}>{busy === "revoke" ? <Loader2 className="animate-spin" aria-hidden /> : null}Withdraw</Button>
          </>
        ) : (
          <>
            {state.kind === "expired" ? <p className="basis-full text-sm text-amber-800 lg:text-right">The last invitation has expired.</p> : null}
            <label className="sr-only" htmlFor={`team-role-${row.email}`}>Role for {row.email}</label>
            <select id={`team-role-${row.email}`} value={role} disabled={busy !== null} onChange={(event) => onRole(event.target.value as Role)} className={cn(FIELD, "flex-1 lg:max-w-60")}>
              {ASSIGNABLE_ROLES.map((id) => <option key={id} value={id}>{roleLabels[id]}</option>)}
            </select>
            <Button type="button" className="h-10 min-w-24 px-4" disabled={busy !== null || isDemo} onClick={() => void run("send")}>{busy === "send" ? <Loader2 className="animate-spin" aria-hidden /> : <Send aria-hidden />}Send</Button>
          </>
        )}
      </div>
    </li>
  );
}
