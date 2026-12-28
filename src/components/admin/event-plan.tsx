"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { CalendarPlus, ExternalLink, Loader2, MapPin, Pencil, Trash2, Users, Video } from "lucide-react";
import { toast } from "sonner";
import { cn } from "cn";
import { DownloadButton, Reserved } from "@/components/admin/reserved";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { errorText, jsonInit, requestJson } from "@/lib/client/request";
import { byMonth, PLAN_STATES, PLAN_STEPS, priceText, type EventPlan, type PlanForm, type PlanState, type PlanStep } from "@/lib/event-plan/rules";
import { formatEventDate, formatEventTime } from "@/lib/format";
import { TEAM_ADDRESSES, teamAddress } from "@/lib/team/addresses";
import { toIstInput } from "@/lib/time";

const URL = "/api/admin/event-calendar";
const CARD = "rounded-2xl bg-white p-5 ring-1 ring-brand-border sm:p-6";
const FIELD = "h-11 w-full min-w-0 rounded-lg border border-brand-border bg-white px-3 text-sm text-brand-ink focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/50";
const FAILED = "This did not work. Please try again.";
const LENGTHS = [30, 60, 90, 120, 150, 180, 210, 240, 300, 360, 480];
const LOOK: Record<PlanState, string> = { idea: "bg-brand-cloud text-brand-secondary", talking: "bg-amber-50 text-amber-900", confirmed: "bg-emerald-50 text-emerald-800", cancelled: "bg-red-50 text-red-800" };
const SHOWN = { all: "All", main: "Main events", online: "Online sessions" } as const;
type Shown = keyof typeof SHOWN;

const lengthText = (minutes: number) => (minutes < 60 ? `${minutes} minutes` : minutes === 60 ? "1 hour" : `${minutes / 60} hours`);
const minutesOf = (plan: EventPlan) => Math.round((Date.parse(plan.endsAt) - Date.parse(plan.startsAt)) / 60_000);
const rupees = (paise: number) => `₹${(paise / 100).toLocaleString("en-IN")}`;
/** An online session needs no hall and no sponsor. */
const stepsOf = (plan: Pick<EventPlan, "online">) => (Object.keys(PLAN_STEPS) as PlanStep[]).filter((step) => !plan.online || step === "called" || step === "dateOk");
const stepName = (plan: Pick<EventPlan, "online">, step: PlanStep) => (plan.online && step === "called" ? "Speaker called" : PLAN_STEPS[step]);

const emptyForm: PlanForm = { online: false, title: "", start: "", minutes: 180, place: "Coimbatore", partner: "", seats: null, price: null, sponsorGoal: null, lead: null, state: "idea", notes: "", eventId: null };
const formOf = (plan: EventPlan): PlanForm => ({
  online: plan.online, title: plan.title, start: toIstInput(plan.startsAt), minutes: minutesOf(plan), place: plan.place, partner: plan.partner, seats: plan.seats,
  price: plan.pricePaise === null ? null : plan.pricePaise / 100, sponsorGoal: plan.sponsorGoalPaise === null ? null : plan.sponsorGoalPaise / 100, lead: plan.lead, state: plan.state, notes: plan.notes, eventId: plan.eventId,
});

interface Props {
  year: number;
  years: number[];
  plans: EventPlan[];
  /** The events that exist on the website, to connect a plan with its page. */
  events: { id: string; title: string }[];
  canEdit: boolean;
  canPublish: boolean;
  isDemo: boolean;
}

export function EventPlanBoard({ year, years, plans, events, canEdit, canPublish, isDemo }: Props) {
  const router = useRouter();
  const [shown, setShown] = React.useState<Shown>("all");
  const [editing, setEditing] = React.useState<{ key: number; plan: EventPlan | null } | null>(null);
  const [deleting, setDeleting] = React.useState<EventPlan | null>(null);
  const [busy, setBusy] = React.useState(false);

  const active = plans.filter((plan) => plan.state !== "cancelled");
  const main = active.filter((plan) => !plan.online);
  const months = byMonth(plans.filter((plan) => shown === "all" || plan.online === (shown === "online")));
  const facts = [
    ["Main events", String(main.length)],
    ["Online sessions", String(active.length - main.length)],
    ["Confirmed", String(active.filter((plan) => plan.state === "confirmed").length)],
    ["Seats at main events", main.reduce((sum, plan) => sum + (plan.seats ?? 0), 0).toLocaleString("en-IN")],
    ["Sponsor goal", rupees(main.reduce((sum, plan) => sum + (plan.sponsorGoalPaise ?? 0), 0))],
  ];

  async function remove(plan: EventPlan) {
    setBusy(true);
    try {
      await requestJson(URL, jsonInit("POST", { action: "delete", id: plan.id }), FAILED);
      toast.success("The event was deleted from the calendar.");
      setDeleting(null);
      router.refresh();
    } catch (error) {
      toast.error(errorText(error, FAILED));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <section className={cn(CARD, "flex flex-col gap-5")}>
        <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
          {facts.map(([label, value]) => (
            <div key={label} className="rounded-xl bg-brand-cloud px-4 py-3 last:col-span-2 sm:last:col-span-1"><dt className="text-xs text-brand-secondary">{label}</dt><dd className="mt-0.5 text-lg font-semibold text-brand-ink tabular-nums">{value}</dd></div>
          ))}
        </dl>
        <div className="flex flex-wrap items-center gap-2">
          {years.length > 1 ? (
            <select aria-label="Year" className={cn(FIELD, "w-auto")} value={year} onChange={(event) => router.push(`/admin/event-calendar?year=${event.target.value}`)}>{years.map((one) => <option key={one} value={one}>{one}</option>)}</select>
          ) : null}
          <div role="group" aria-label="Which events" className="flex flex-wrap gap-1 rounded-lg bg-brand-cloud p-1">
            {(Object.keys(SHOWN) as Shown[]).map((key) => (
              <button key={key} type="button" aria-pressed={shown === key} onClick={() => setShown(key)} className={cn("h-9 rounded-md px-3 text-sm font-medium text-brand-secondary focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/50", shown === key && "bg-white text-brand-ink shadow-xs")}>{SHOWN[key]}</button>
            ))}
          </div>
          <div className="grid w-full gap-2 sm:ml-auto sm:flex sm:w-auto">
            <DownloadButton href={`${URL}/export?year=${year}`} what="Downloading the event calendar" className="h-11 px-4" disabled={isDemo || !plans.length}>Download PDF</DownloadButton>
            {canEdit ? <Button type="button" className="h-11 px-5" onClick={() => setEditing({ key: Date.now(), plan: null })}><CalendarPlus aria-hidden /> Add an Event</Button> : null}
          </div>
        </div>
      </section>

      {months.length ? months.map(({ month, plans: entries }) => (
        <section key={month} aria-label={month} className="flex flex-col gap-3">
          <h2 className="text-lg font-semibold text-brand-ink">{month}</h2>
          <div className="grid gap-4 lg:grid-cols-2">
            {entries.map((plan) => <PlanCard key={plan.id} plan={plan} canEdit={canEdit && (canPublish || plan.state !== "confirmed")} isDemo={isDemo} onEdit={() => setEditing({ key: Date.now(), plan })} onDelete={() => setDeleting(plan)} />)}
          </div>
        </section>
      )) : <p className={cn(CARD, "text-sm text-brand-secondary")}>There is no event here yet.</p>}

      <Dialog open={editing !== null} onOpenChange={(open) => { if (!open) setEditing(null); }}>
        <DialogContent className="max-h-[calc(100dvh-2rem)] gap-0 overflow-y-auto p-0 sm:max-w-3xl">
          {editing ? <PlanEditor key={editing.key} plan={editing.plan} events={events} canPublish={canPublish} isDemo={isDemo} onSaved={() => { setEditing(null); router.refresh(); }} /> : null}
        </DialogContent>
      </Dialog>

      <Dialog open={deleting !== null} onOpenChange={(open) => { if (!open && !busy) setDeleting(null); }}>
        <DialogContent className="gap-0 p-0 sm:max-w-md">
          <div className="flex flex-col gap-2 px-6 pt-6 pb-4">
            <DialogTitle className="pr-8 text-lg font-bold text-balance text-brand-ink">Delete this event from the calendar?</DialogTitle>
            <DialogDescription className="text-sm leading-6 text-brand-secondary">{deleting?.title}. It is removed for good. To keep it for later, choose Edit and set it to Cancelled.</DialogDescription>
          </div>
          <div className="flex flex-col-reverse gap-2 border-t border-brand-border p-4 sm:flex-row sm:justify-end">
            <DialogClose disabled={busy} render={<Button variant="outline" className="h-10 px-4" />}>Go Back</DialogClose>
            <Button type="button" variant="destructive" className="h-10 px-4" disabled={busy} onClick={() => deleting && void remove(deleting)}>{busy ? <Loader2 className="animate-spin" aria-hidden /> : null}Delete</Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function PlanCard({ plan, canEdit, isDemo, onEdit, onDelete }: { plan: EventPlan; canEdit: boolean; isDemo: boolean; onEdit: () => void; onDelete: () => void }) {
  const router = useRouter();
  const [saving, setSaving] = React.useState<PlanStep | null>(null);
  const lead = plan.lead ? teamAddress(plan.lead)?.name ?? "Former address" : null;
  const facts = plan.online ? ["Free"] : [plan.seats ? `${plan.seats} seats` : "", priceText(plan.pricePaise), plan.sponsorGoalPaise ? `Sponsor goal ${rupees(plan.sponsorGoalPaise)}` : ""].filter(Boolean);

  async function tick(step: PlanStep, done: boolean) {
    setSaving(step);
    try {
      await requestJson(URL, jsonInit("POST", { action: "tick", id: plan.id, step, done }), FAILED);
      router.refresh();
    } catch (error) {
      toast.error(errorText(error, FAILED));
    } finally {
      setSaving(null);
    }
  }

  return (
    <article className={cn(CARD, "flex min-w-0 flex-col gap-4", plan.state === "cancelled" && "opacity-70")}>
      <div className="min-w-0">
        <div className="flex items-start justify-between gap-3">
          <h3 className="min-w-0 text-base font-semibold break-words text-brand-ink">{plan.title}</h3>
          <span className={cn("shrink-0 rounded-full px-2.5 py-0.5 text-xs font-semibold", LOOK[plan.state])}>{PLAN_STATES[plan.state]}</span>
        </div>
        <p className="mt-1 text-sm font-medium text-brand-ink">{formatEventDate(plan.startsAt)}, {formatEventTime(plan.startsAt)} to {formatEventTime(plan.endsAt)}</p>
        <ul className="mt-2 flex flex-col gap-1 text-sm text-brand-secondary">
          <li className="flex items-start gap-2">{plan.online ? <Video className="mt-0.5 size-4 shrink-0" aria-hidden /> : <MapPin className="mt-0.5 size-4 shrink-0" aria-hidden />}<span className="min-w-0 break-words">{[plan.place || "Place open", ...facts].join(" · ")}</span></li>
          {plan.partner ? <li className="flex items-start gap-2"><Users className="mt-0.5 size-4 shrink-0" aria-hidden /><span className="min-w-0 break-words">With {plan.partner}</span></li> : null}
        </ul>
        {plan.notes ? <p className="mt-2 text-sm leading-6 break-words whitespace-pre-line text-brand-secondary">{plan.notes}</p> : null}
      </div>
      <fieldset className="grid gap-2 sm:grid-cols-2">
        <legend className="sr-only">Steps for {plan.title}</legend>
        {stepsOf(plan).map((step) => (
          <label key={step} className="flex min-h-10 cursor-pointer items-center gap-2.5 rounded-lg border border-brand-border px-3 text-sm text-brand-ink has-disabled:cursor-default">
            {saving === step ? <Loader2 className="size-4 shrink-0 animate-spin" aria-hidden /> : <input type="checkbox" className="size-4 shrink-0 accent-brand-ink" checked={plan[step]} disabled={!canEdit || isDemo || saving !== null} onChange={(event) => void tick(step, event.target.checked)} />}
            {stepName(plan, step)}
          </label>
        ))}
      </fieldset>
      <div className="mt-auto flex flex-wrap items-center gap-2 border-t border-brand-border pt-4 text-sm">
        <p className="mr-auto text-brand-secondary">{lead ? <>Leader: <span className="font-medium text-brand-ink">{lead}</span></> : "No leader yet"}</p>
        {plan.eventSlug ? <Link href={`/events/${plan.eventSlug}`} target="_blank" className="inline-flex h-9 items-center gap-1.5 text-sm font-semibold text-brand-ink underline underline-offset-4">Event page <ExternalLink className="size-3.5" aria-hidden /></Link> : null}
        {canEdit ? <Button type="button" variant="outline" className="h-9 px-3" disabled={isDemo} onClick={onEdit}><Pencil aria-hidden /> Edit</Button> : null}
        {canEdit ? <Reserved permission="records.delete" what="Deleting an event from the calendar"><Button type="button" variant="outline" size="icon" className="size-9" aria-label={`Delete ${plan.title}`} disabled={isDemo} onClick={onDelete}><Trash2 aria-hidden /></Button></Reserved> : null}
      </div>
    </article>
  );
}

function PlanEditor({ plan, events, canPublish, isDemo, onSaved }: { plan: EventPlan | null; events: Props["events"]; canPublish: boolean; isDemo: boolean; onSaved: () => void }) {
  const [form, setForm] = React.useState<PlanForm>(plan ? formOf(plan) : emptyForm);
  const [busy, setBusy] = React.useState(false);
  const [problem, setProblem] = React.useState<string | null>(null);
  const set = <K extends keyof PlanForm>(key: K, value: PlanForm[K]) => setForm((current) => ({ ...current, [key]: value }));
  const number = (key: "seats" | "price" | "sponsorGoal") => ({ value: form[key] ?? "", onChange: (event: React.ChangeEvent<HTMLInputElement>) => set(key, event.target.value === "" ? null : Number(event.target.value)) });
  const lengths = [...new Set([...LENGTHS, form.minutes])].sort((a, b) => a - b);

  async function save(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setProblem(null);
    try {
      await requestJson(URL, jsonInit("POST", { action: "save", id: plan?.id ?? null, form }), FAILED);
      toast.success(plan ? "The event was changed." : "The event is in the calendar.");
      onSaved();
    } catch (error) {
      setProblem(errorText(error, FAILED));
      setBusy(false);
    }
  }

  return (
    <form onSubmit={save} className="flex flex-col">
      <div className="px-6 pt-6 pb-4">
        <DialogTitle className="pr-8 text-lg font-bold text-brand-ink">{plan ? "Change the event" : "Add an event"}</DialogTitle>
        <DialogDescription className="mt-1 text-sm text-brand-secondary">Only the team sees this. When you set it to Confirmed, the title, the date and the place also appear on the Events page.</DialogDescription>
      </div>
      <div className="grid gap-4 px-6 pb-5 sm:grid-cols-2">
        <div className="flex flex-col gap-1.5 sm:col-span-2"><Label htmlFor="plan-title">Title</Label><Input id="plan-title" required maxLength={140} className="h-11" value={form.title} onChange={(event) => set("title", event.target.value)} /></div>
        <div className="flex flex-col gap-1.5"><Label htmlFor="plan-start">Date and start time (Indian time)</Label><input id="plan-start" type="datetime-local" required className={FIELD} value={form.start} onChange={(event) => set("start", event.target.value.slice(0, 16))} /></div>
        <div className="flex flex-col gap-1.5"><Label htmlFor="plan-length">Length</Label><select id="plan-length" className={FIELD} value={form.minutes} onChange={(event) => set("minutes", Number(event.target.value))}>{lengths.map((minutes) => <option key={minutes} value={minutes}>{lengthText(minutes)}</option>)}</select></div>
        <div className="flex flex-col gap-1.5"><Label htmlFor="plan-kind">Kind of event</Label><select id="plan-kind" className={FIELD} value={form.online ? "online" : "main"} onChange={(event) => { const online = event.target.value === "online"; setForm((current) => ({ ...current, online, place: online ? "Google Meet" : current.place === "Google Meet" ? "" : current.place })); }}><option value="main">Main event</option><option value="online">Online session</option></select></div>
        <div className="flex flex-col gap-1.5"><Label htmlFor="plan-place">Place</Label><Input id="plan-place" maxLength={140} className="h-11" value={form.place} onChange={(event) => set("place", event.target.value)} /></div>
        <div className="flex flex-col gap-1.5 sm:col-span-2"><Label htmlFor="plan-partner">{form.online ? "Speaker or partner" : "Partner"} <span className="font-normal text-brand-muted">(optional)</span></Label><Input id="plan-partner" maxLength={200} className="h-11" value={form.partner} onChange={(event) => set("partner", event.target.value)} /></div>
        {form.online ? null : (
          <div className="grid gap-4 sm:col-span-2 sm:grid-cols-3">
            <div className="flex flex-col gap-1.5"><Label htmlFor="plan-seats">Seats</Label><Input id="plan-seats" type="number" min={1} max={10000} className="h-11" {...number("seats")} /></div>
            <div className="flex flex-col gap-1.5"><Label htmlFor="plan-price">Ticket price in ₹</Label><Input id="plan-price" type="number" min={0} max={1000000} step={1} placeholder="Not decided" className="h-11" {...number("price")} /></div>
            <div className="flex flex-col gap-1.5"><Label htmlFor="plan-goal">Sponsor goal in ₹</Label><Input id="plan-goal" type="number" min={0} max={1000000} step={1} className="h-11" {...number("sponsorGoal")} /></div>
          </div>
        )}
        <div className="flex flex-col gap-1.5"><Label htmlFor="plan-lead">Leader</Label><select id="plan-lead" className={FIELD} value={form.lead ?? ""} onChange={(event) => set("lead", event.target.value || null)}><option value="">Not decided yet</option>{TEAM_ADDRESSES.map((person) => <option key={person.email} value={person.email}>{person.name} ({person.email.split("@")[0].split(".").at(-1)})</option>)}</select></div>
        <div className="flex flex-col gap-1.5"><Label htmlFor="plan-state">State</Label><select id="plan-state" className={FIELD} value={form.state} onChange={(event) => set("state", event.target.value as PlanState)}>{(Object.keys(PLAN_STATES) as PlanState[]).map((state) => <option key={state} value={state} disabled={state === "confirmed" && !canPublish}>{PLAN_STATES[state]}</option>)}</select></div>
        <div className="flex flex-col gap-1.5 sm:col-span-2"><Label htmlFor="plan-event">Page of the event on the website</Label><select id="plan-event" className={FIELD} value={form.eventId ?? ""} onChange={(event) => set("eventId", event.target.value || null)}><option value="">Not created yet</option>{plan?.eventId && !events.some((one) => one.id === plan.eventId) ? <option value={plan.eventId}>The connected event</option> : null}{events.map((one) => <option key={one.id} value={one.id}>{one.title}</option>)}</select></div>
        <div className="flex flex-col gap-1.5 sm:col-span-2"><Label htmlFor="plan-notes">Notes <span className="font-normal text-brand-muted">(optional)</span></Label><Textarea id="plan-notes" rows={3} maxLength={1000} value={form.notes} onChange={(event) => set("notes", event.target.value)} /></div>
        {problem ? <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-800 sm:col-span-2">{problem}</p> : null}
      </div>
      <div className="flex flex-col-reverse gap-2 border-t border-brand-border p-4 sm:flex-row sm:justify-end">
        <DialogClose disabled={busy} render={<Button type="button" variant="outline" className="h-11 px-5" />}>Close</DialogClose>
        <Button type="submit" className="h-11 px-5" disabled={busy || isDemo}>{busy ? <Loader2 className="animate-spin" aria-hidden /> : null}Save</Button>
      </div>
    </form>
  );
}
