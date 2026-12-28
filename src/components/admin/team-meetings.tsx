"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { BellRing, CalendarPlus, Copy, Eye, FileText, Loader2, NotebookPen, Pencil, Plus, RotateCcw, Send, Trash2, Video, X, XCircle } from "lucide-react";
import { toast } from "sonner";
import { cn } from "cn";
import { AutoRefresh } from "@/components/admin/auto-refresh";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { errorText, jsonInit, requestJson } from "@/lib/client/request";
import { formatDateTime, formatEventDate, formatEventTime } from "@/lib/format";
import { TEAM_ADDRESSES, teamAddress } from "@/lib/team/addresses";
import { agendaTopics, MEETING_LENGTHS, MEETINGS_PER_MONTH, monthPlan, type Delivery, type MeetingForm, type MeetingTask, type MeetingWithDelivery } from "@/lib/team/meeting-rules";
import { toIstInput } from "@/lib/time";

const URL = "/api/admin/team-meetings";
const CARD = "rounded-2xl bg-white p-5 ring-1 ring-brand-border sm:p-7";
const FIELD = "h-11 w-full rounded-lg border border-brand-border bg-white px-3 text-sm text-brand-ink focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/50";
const FAILED = "This did not work. Please try again.";
const people = (count: number) => `${count} ${count === 1 ? "person" : "people"}`;
const lengthText = (minutes: number) => (minutes < 60 ? `${minutes} minutes` : minutes === 60 ? "1 hour" : `${minutes / 60} hours`);
const minutesOf = (meeting: MeetingWithDelivery) => Math.round((Date.parse(meeting.endsAt) - Date.parse(meeting.startsAt)) / 60_000);

const DELIVERY: Record<Delivery, { label: string; look: string }> = {
  waiting: { label: "Sending", look: "bg-amber-50 text-amber-900" },
  sent: { label: "Sent", look: "bg-sky-50 text-sky-900" },
  delivered: { label: "Delivered", look: "bg-emerald-50 text-emerald-800" },
  returned: { label: "Returned, please check the address", look: "bg-red-50 text-red-800" },
  failed: { label: "Not sent", look: "bg-red-50 text-red-800" },
};

type Step = "send" | "remind" | "cancel" | "retry" | "delete" | "send_notes";
const STEPS: Record<Exclude<Step, "retry">, { title: (meeting: MeetingWithDelivery) => string; text: string; button: string; danger?: boolean }> = {
  send: { title: (m) => `Send the invitation to ${people(m.recipients.length)}?`, text: "Everybody below gets an email with the date, the time, the topics and the Google Meet link.", button: "Send Invitation" },
  remind: { title: (m) => `Send a reminder to ${people(m.recipients.length)}?`, text: "Everybody below gets a short reminder with the Google Meet link. It can be sent once a day.", button: "Send Reminder" },
  cancel: { title: () => "Cancel this meeting?", text: "Everybody below gets an email that the meeting will not take place. This cannot be taken back.", button: "Cancel the Meeting", danger: true },
  send_notes: { title: (m) => `Send the notes to ${people(m.recipients.length)}?`, text: "Everybody below gets an email with the decisions and tasks that are saved. Their own tasks are at the top.", button: "Send Notes" },
  delete: { title: () => "Delete this draft?", text: "Nobody was told about this meeting yet. The draft is removed for good.", button: "Delete Draft", danger: true },
};
const DONE: Record<Step, (emails: number) => string> = {
  send: (n) => `The invitation is on its way to ${people(n)}.`,
  remind: (n) => `The reminder is on its way to ${people(n)}.`,
  cancel: (n) => `The meeting is cancelled. ${people(n)} will be told by email.`,
  retry: (n) => `The email is on its way again to ${people(n)}.`,
  send_notes: (n) => `The notes are on their way to ${people(n)}.`,
  delete: () => "The draft was deleted.",
};

const emptyForm = (): MeetingForm => ({ title: "CSC Team Meeting", purpose: "", agenda: "", start: "", minutes: 60, meetLink: "", recipients: TEAM_ADDRESSES.map((person) => person.email), accessNote: false, attachment: null });
const formOf = (meeting: MeetingWithDelivery): MeetingForm => ({
  title: meeting.title, purpose: meeting.purpose, agenda: meeting.agenda, start: toIstInput(meeting.startsAt), minutes: minutesOf(meeting), meetLink: meeting.meetLink ?? "",
  recipients: meeting.recipients.filter((email) => teamAddress(email)), accessNote: meeting.accessNote, attachment: meeting.attachment,
});

export function TeamMeetings({ meetings, canManage, now, isDemo }: { meetings: MeetingWithDelivery[]; canManage: boolean; now: number; isDemo: boolean }) {
  const router = useRouter();
  // Null while the form is closed. `meeting` is the one that is being changed.
  const [editing, setEditing] = React.useState<{ key: number; form: MeetingForm; meeting: MeetingWithDelivery | null } | null>(null);
  const [asking, setAsking] = React.useState<{ step: Exclude<Step, "retry">; meeting: MeetingWithDelivery } | null>(null);
  const [preview, setPreview] = React.useState<{ subject: string; html: string; to: string } | null>(null);
  const [busy, setBusy] = React.useState<string | null>(null);
  const formRef = React.useRef<HTMLDivElement>(null);

  const isOver = (meeting: MeetingWithDelivery) => Date.parse(meeting.endsAt) <= now;
  const coming = meetings.filter((meeting) => !isOver(meeting) && meeting.status !== "cancelled").reverse();
  const past = meetings.filter((meeting) => isOver(meeting) || meeting.status === "cancelled");
  const sending = meetings.some((meeting) => Object.values(meeting.delivery).includes("waiting"));

  function open(form: MeetingForm, meeting: MeetingWithDelivery | null) {
    setEditing({ key: Date.now(), form, meeting });
    window.setTimeout(() => formRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 50);
  }

  async function run(step: Step, meeting: Pick<MeetingWithDelivery, "id">) {
    setBusy(`${step}:${meeting.id}`);
    try {
      const { emails = 0 } = await requestJson<{ emails?: number }>(URL, jsonInit("POST", { action: step, id: meeting.id }), FAILED);
      toast.success(DONE[step](emails));
      setAsking(null);
      router.refresh();
    } catch (error) {
      toast.error(errorText(error, FAILED));
    } finally {
      setBusy(null);
    }
  }

  async function show(meeting: MeetingWithDelivery) {
    setBusy(`preview:${meeting.id}`);
    try {
      setPreview(await requestJson<{ subject: string; html: string; to: string }>(URL, jsonInit("POST", { action: "preview", id: meeting.id }), FAILED));
    } catch (error) {
      toast.error(errorText(error, FAILED));
    } finally {
      setBusy(null);
    }
  }

  const actions = { busy, isDemo, canManage, onEdit: (m: MeetingWithDelivery) => open(formOf(m), m), onCopy: (m: MeetingWithDelivery) => open({ ...formOf(m), start: "" }, null), onAsk: (step: Exclude<Step, "retry">, meeting: MeetingWithDelivery) => setAsking({ step, meeting }), onRetry: (m: MeetingWithDelivery) => void run("retry", m), onPreview: (m: MeetingWithDelivery) => void show(m) };

  return (
    <div className="flex flex-col gap-6">
      {sending ? <AutoRefresh seconds={5} /> : null}
      {canManage ? (
        <section className={cn(CARD, "flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between")}>
          <ul className="grid gap-3 sm:grid-cols-2">
            {monthPlan(meetings, now).map(({ month, planned }) => (
              <li key={month} className="rounded-xl bg-brand-cloud px-5 py-3">
                <p className="text-sm font-semibold text-brand-ink">{month}</p>
                <p className={cn("text-sm", planned >= MEETINGS_PER_MONTH ? "text-emerald-700" : "text-brand-secondary")}>{planned} of {MEETINGS_PER_MONTH} meetings planned</p>
              </li>
            ))}
          </ul>
          <Button type="button" className="h-11 px-5" onClick={() => open(emptyForm(), null)}><CalendarPlus aria-hidden /> Plan a Meeting</Button>
        </section>
      ) : null}

      {editing ? (
        <div ref={formRef} className="scroll-mt-24">
          <PlanForm key={editing.key} initial={editing.form} meeting={editing.meeting} isDemo={isDemo} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); router.refresh(); }} />
        </div>
      ) : null}

      <section className="flex flex-col gap-4" aria-labelledby="coming-meetings">
        <h2 id="coming-meetings" className="text-lg font-semibold text-brand-ink">Coming meetings</h2>
        {coming.length ? coming.map((meeting) => <MeetingCard key={meeting.id} meeting={meeting} now={now} {...actions} />) : <p className={cn(CARD, "text-sm text-brand-secondary")}>{canManage ? "No meeting is planned yet. Choose Plan a Meeting to add the first one." : "No meeting is planned at the moment. You will get an email when there is one."}</p>}
      </section>

      {past.length ? (
        <section className="flex flex-col gap-4" aria-labelledby="past-meetings">
          <h2 id="past-meetings" className="text-lg font-semibold text-brand-ink">Past and cancelled meetings</h2>
          {past.map((meeting) => <MeetingCard key={meeting.id} meeting={meeting} now={now} over {...actions} />)}
        </section>
      ) : null}

      <Dialog open={asking !== null} onOpenChange={(next) => { if (!next && !busy) setAsking(null); }}>
        <DialogContent className="max-h-[calc(100dvh-2rem)] gap-0 overflow-y-auto p-0 sm:max-w-lg">
          {asking ? (
            <>
              <div className="flex flex-col gap-2 px-6 pt-6 pb-4">
                <DialogTitle className="pr-8 text-lg font-bold text-balance text-brand-ink">{STEPS[asking.step].title(asking.meeting)}</DialogTitle>
                <DialogDescription className="text-sm leading-6 text-brand-secondary">{STEPS[asking.step].text}</DialogDescription>
                <p className="mt-1 rounded-xl bg-brand-cloud p-3 text-sm text-brand-ink"><strong className="font-semibold">{asking.meeting.title}</strong><br />{formatEventDate(asking.meeting.startsAt)}, {formatEventTime(asking.meeting.startsAt)}</p>
                {asking.step === "delete" ? null : <ul className="mt-1 grid gap-1 text-sm text-brand-secondary">{asking.meeting.recipients.map((email) => <li key={email} className="break-all">{email}</li>)}</ul>}
              </div>
              <div className="flex flex-col-reverse gap-2 border-t border-brand-border p-4 sm:flex-row sm:justify-end">
                <DialogClose disabled={busy !== null} render={<Button variant="outline" className="h-10 px-4" />}>Go Back</DialogClose>
                <Button type="button" className="h-10 px-4" variant={STEPS[asking.step].danger ? "destructive" : "default"} disabled={busy !== null} onClick={() => void run(asking.step, asking.meeting)}>
                  {busy ? <Loader2 className="animate-spin" aria-hidden /> : null}{STEPS[asking.step].button}
                </Button>
              </div>
            </>
          ) : null}
        </DialogContent>
      </Dialog>

      <Dialog open={preview !== null} onOpenChange={(next) => { if (!next) setPreview(null); }}>
        <DialogContent className="h-[calc(100dvh-2rem)] grid-rows-[auto_1fr] gap-0 overflow-hidden p-0 sm:max-w-2xl">
          <div className="flex flex-col gap-1 border-b border-brand-border px-5 py-4 pr-14">
            <DialogTitle className="text-base font-bold break-words text-brand-ink">{preview?.subject}</DialogTitle>
            <DialogDescription className="text-xs text-brand-secondary">This is how the email to {preview?.to} looks. Nothing is sent.</DialogDescription>
          </div>
          {preview ? <iframe srcDoc={preview.html} title="Preview of the email" sandbox="allow-popups allow-popups-to-escape-sandbox" className="size-full bg-white" /> : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}

interface CardProps {
  meeting: MeetingWithDelivery;
  now: number;
  over?: boolean;
  canManage: boolean;
  isDemo: boolean;
  busy: string | null;
  onEdit: (meeting: MeetingWithDelivery) => void;
  onCopy: (meeting: MeetingWithDelivery) => void;
  onAsk: (step: Exclude<Step, "retry">, meeting: MeetingWithDelivery) => void;
  onRetry: (meeting: MeetingWithDelivery) => void;
  onPreview: (meeting: MeetingWithDelivery) => void;
}

function MeetingCard({ meeting, now, over = false, canManage, isDemo, busy, onEdit, onCopy, onAsk, onRetry, onPreview }: CardProps) {
  const [writing, setWriting] = React.useState(false);
  const started = meeting.status === "sent" && Date.parse(meeting.startsAt) <= now;
  const decisions = agendaTopics(meeting.decisions);
  const topics = agendaTopics(meeting.agenda);
  const states = Object.values(meeting.delivery);
  const problems = states.filter((state) => state === "failed" || state === "returned").length;
  const badge = meeting.status === "draft" ? { text: "Draft, not sent yet", look: "bg-amber-50 text-amber-900" } : meeting.status === "cancelled" ? { text: "Cancelled", look: "bg-red-50 text-red-800" } : over ? { text: "Over", look: "bg-brand-cloud text-brand-secondary" } : { text: "Invitation sent", look: "bg-emerald-50 text-emerald-800" };
  const off = busy !== null || isDemo;
  const working = (step: string) => busy === `${step}:${meeting.id}`;

  return (
    <article className={CARD}>
      <div className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-base font-semibold break-words text-brand-ink">{meeting.title}</h3>
            <span className={cn("rounded-full px-2.5 py-0.5 text-xs font-semibold", badge.look)}>{badge.text}</span>
          </div>
          <p className="mt-1 text-sm font-medium text-brand-ink">{formatEventDate(meeting.startsAt)}, {formatEventTime(meeting.startsAt)} to {formatEventTime(meeting.endsAt)} <span className="font-normal text-brand-muted">({lengthText(minutesOf(meeting))})</span></p>
          <p className="mt-3 max-w-prose text-sm leading-6 break-words whitespace-pre-line text-brand-secondary">{meeting.purpose}</p>
          {topics.length ? <ol className="mt-2 list-decimal pl-5 text-sm leading-6 text-brand-secondary">{topics.map((topic, index) => <li key={index} className="break-words">{topic}</li>)}</ol> : null}
        </div>
        {!over && meeting.meetLink ? <Button variant="outline" className="h-10 px-4" render={<a href={meeting.meetLink} target="_blank" rel="noopener noreferrer" />}><Video aria-hidden /> Join with Google Meet</Button> : null}
      </div>
      {meeting.attachment ? <a href={`${URL}/file?meeting=${meeting.id}`} target="_blank" rel="noopener noreferrer" className="mt-3 inline-flex max-w-full items-center gap-2 text-sm font-semibold break-all text-brand-ink underline underline-offset-4"><FileText className="size-4 shrink-0" aria-hidden />{meeting.attachment.name}</a> : null}
      {!writing && (decisions.length || meeting.tasks.length) ? (
        <div className="mt-4 grid gap-4 rounded-xl border border-brand-border p-4 md:grid-cols-2">
          {decisions.length ? <div><h4 className="text-sm font-semibold text-brand-ink">Decisions</h4><ul className="mt-1 list-disc pl-5 text-sm leading-6 text-brand-secondary">{decisions.map((item, index) => <li key={index} className="break-words">{item}</li>)}</ul></div> : null}
          {meeting.tasks.length ? <div><h4 className="text-sm font-semibold text-brand-ink">Tasks</h4><ul className="mt-1 flex flex-col gap-1 text-sm text-brand-secondary">{meeting.tasks.map((task, index) => <li key={index} className="break-words"><span className="font-medium text-brand-ink">{teamAddress(task.who)?.name ?? task.who}:</span> {task.what}{task.until ? `, until ${formatEventDate(`${task.until}T12:00:00+05:30`)}` : ""}</li>)}</ul></div> : null}
          {meeting.notesSentAt ? <p className="text-xs text-brand-muted md:col-span-2">Notes sent: {formatDateTime(meeting.notesSentAt)}</p> : null}
        </div>
      ) : null}
      {writing ? <NotesForm meeting={meeting} isDemo={isDemo} onClose={() => setWriting(false)} /> : null}
      {!over && !meeting.meetLink ? <p className="mt-4 rounded-xl bg-amber-50 p-3 text-sm text-amber-950">The Google Meet link is still missing. Choose Edit to add it, then the invitation can be sent.</p> : null}

      {canManage ? (
        <>
          <details className="group mt-4 rounded-xl bg-brand-cloud" open={problems > 0 || undefined}>
            <summary className="flex min-h-11 cursor-pointer flex-wrap items-center justify-between gap-2 px-4 py-2 text-sm font-semibold text-brand-ink">
              {people(meeting.recipients.length)} {meeting.status === "draft" ? "on the list" : "invited"}
              <span className="text-xs font-medium text-brand-secondary">
                {states.length ? `${states.filter((state) => state === "delivered").length} delivered, ${states.filter((state) => state === "sent").length} sent, ${states.filter((state) => state === "waiting").length} on the way${problems ? `, ${problems} not received` : ""}` : "Show the names"}
              </span>
            </summary>
            <ul className="divide-y divide-brand-border/70 px-4 pb-2">
              {meeting.recipients.map((email) => {
                const person = teamAddress(email);
                const state = meeting.delivery[email];
                return (
                  <li key={email} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-2 text-sm">
                    <span className="min-w-0"><span className="font-medium text-brand-ink">{person?.name ?? "Former address"}</span><span className="block text-xs break-all text-brand-secondary">{email}</span></span>
                    {state ? <span className={cn("rounded-full px-2.5 py-0.5 text-xs font-semibold", DELIVERY[state].look)}>{DELIVERY[state].label}</span> : null}
                  </li>
                );
              })}
            </ul>
          </details>
          {meeting.remindedAt && !over ? <p className="mt-2 text-xs text-brand-muted">Last reminder: {formatDateTime(meeting.remindedAt)}</p> : null}
          <div className="mt-4 flex flex-wrap gap-2 border-t border-brand-border pt-4">
            {meeting.status === "draft" && !over ? <Button type="button" className="h-10 px-4" disabled={off || !meeting.meetLink} onClick={() => onAsk("send", meeting)}><Send aria-hidden /> Send Invitation to {people(meeting.recipients.length)}</Button> : null}
            {started && !writing ? <Button type="button" variant={decisions.length || meeting.tasks.length ? "outline" : "default"} className="h-10 px-4" disabled={off} onClick={() => setWriting(true)}><NotebookPen aria-hidden /> {decisions.length || meeting.tasks.length ? "Change Notes" : "Write Notes"}</Button> : null}
            {started && !writing && (decisions.length || meeting.tasks.length) ? <Button type="button" className="h-10 px-4" disabled={off} onClick={() => onAsk("send_notes", meeting)}><Send aria-hidden /> Send Notes</Button> : null}
            {meeting.status === "sent" && !over && !started ? <Button type="button" className="h-10 px-4" disabled={off} onClick={() => onAsk("remind", meeting)}><BellRing aria-hidden /> Send Reminder</Button> : null}
            {problems ? <Button type="button" variant="outline" className="h-10 px-4" disabled={off} onClick={() => onRetry(meeting)}>{working("retry") ? <Loader2 className="animate-spin" aria-hidden /> : <RotateCcw aria-hidden />} Send Again to {people(problems)}</Button> : null}
            {!over ? <Button type="button" variant="outline" className="h-10 px-4" disabled={off} onClick={() => onEdit(meeting)}><Pencil aria-hidden /> Edit</Button> : null}
            {meeting.meetLink ? <Button type="button" variant="outline" className="h-10 px-4" disabled={off} onClick={() => onPreview(meeting)}>{working("preview") ? <Loader2 className="animate-spin" aria-hidden /> : <Eye aria-hidden />} Preview Email</Button> : null}
            <Button type="button" variant="outline" className="h-10 px-4" disabled={off} onClick={() => onCopy(meeting)}><Copy aria-hidden /> Use Again</Button>
            {meeting.status === "sent" && !over ? <Button type="button" variant="destructive" className="h-10 px-4" disabled={off} onClick={() => onAsk("cancel", meeting)}><XCircle aria-hidden /> Cancel Meeting</Button> : null}
            {meeting.status === "draft" ? <Button type="button" variant="destructive" className="h-10 px-4" disabled={off} onClick={() => onAsk("delete", meeting)}><Trash2 aria-hidden /> Delete Draft</Button> : null}
          </div>
        </>
      ) : null}
    </article>
  );
}

function PlanForm({ initial, meeting, isDemo, onClose, onSaved }: { initial: MeetingForm; meeting: MeetingWithDelivery | null; isDemo: boolean; onClose: () => void; onSaved: () => void }) {
  const [form, setForm] = React.useState(initial);
  const [busy, setBusy] = React.useState(false);
  const [uploading, setUploading] = React.useState(false);
  const [problem, setProblem] = React.useState<string | null>(null);
  const announced = meeting?.status === "sent";
  const invited = new Set(announced ? meeting.recipients : []);
  const set = <K extends keyof MeetingForm>(key: K, value: MeetingForm[K]) => setForm((current) => ({ ...current, [key]: value }));
  const lengths = [...new Set([...MEETING_LENGTHS, initial.minutes])].sort((a, b) => a - b);

  async function attach(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setProblem(null);
    if (file.size > 4 * 1024 * 1024) return setProblem("This PDF is larger than 4 MB. Please choose a smaller one.");
    setUploading(true);
    try {
      const body = new FormData();
      body.append("file", file);
      const stored = await requestJson<{ path: string; name: string }>(`${URL}/file`, { method: "POST", body }, "The file could not be stored. Please try again.");
      set("attachment", { path: stored.path, name: stored.name });
    } catch (error) {
      setProblem(errorText(error, FAILED));
    } finally {
      setUploading(false);
    }
  }

  async function save(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setProblem(null);
    try {
      const { emails } = await requestJson<{ emails: number }>(URL, jsonInit("POST", { action: "save", id: meeting?.id ?? null, form }), FAILED);
      toast.success(announced ? `Saved. ${people(emails)} will be told by email.` : "Saved. The invitation is sent when you press Send Invitation.");
      onSaved();
    } catch (error) {
      setProblem(errorText(error, FAILED));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={save} className={cn(CARD, "flex flex-col gap-5")}>
      <div>
        <h2 className="text-lg font-semibold text-brand-ink">{meeting ? "Change the meeting" : "Plan a meeting"}</h2>
        <p className="mt-1 text-sm text-brand-secondary">{announced ? "The invitation was already sent. Everybody gets an email with the new details when you save." : "Saving does not send anything. You can look at the email first and then send it."}</p>
      </div>
      <div className="grid gap-5 md:grid-cols-2">
        <div className="flex flex-col gap-1.5 md:col-span-2"><Label htmlFor="meeting-title">Title</Label><Input id="meeting-title" required maxLength={120} className="h-11" value={form.title} onChange={(event) => set("title", event.target.value)} /></div>
        <div className="flex flex-col gap-1.5"><Label htmlFor="meeting-start">Date and start time (Indian time)</Label><input id="meeting-start" type="datetime-local" required className={FIELD} value={form.start} onChange={(event) => set("start", event.target.value.slice(0, 16))} /></div>
        <div className="flex flex-col gap-1.5"><Label htmlFor="meeting-length">Length</Label><select id="meeting-length" className={FIELD} value={form.minutes} onChange={(event) => set("minutes", Number(event.target.value))}>{lengths.map((minutes) => <option key={minutes} value={minutes}>{lengthText(minutes)}</option>)}</select></div>
        <div className="flex flex-col gap-1.5 md:col-span-2"><Label htmlFor="meeting-link">Google Meet link</Label><Input id="meeting-link" className="h-11" maxLength={1000} inputMode="url" autoComplete="off" placeholder="https://meet.google.com/abc-defg-hij" value={form.meetLink} onChange={(event) => set("meetLink", event.target.value)} /><p className="text-xs text-brand-muted">Paste the link from Google Meet. You can also add it later, but it is needed before sending.</p></div>
        <div className="flex flex-col gap-1.5"><Label htmlFor="meeting-purpose">What is this meeting about?</Label><Textarea id="meeting-purpose" required maxLength={600} rows={5} value={form.purpose} onChange={(event) => set("purpose", event.target.value)} /></div>
        <div className="flex flex-col gap-1.5"><Label htmlFor="meeting-agenda">Topics, one in each line <span className="font-normal text-brand-muted">(optional)</span></Label><Textarea id="meeting-agenda" maxLength={1500} rows={5} value={form.agenda} onChange={(event) => set("agenda", event.target.value)} /></div>
      </div>
      <fieldset>
        <legend className="text-sm font-medium text-brand-ink">Invite ({form.recipients.length} of {TEAM_ADDRESSES.length})</legend>
        <div className="mt-2 grid gap-2 md:grid-cols-2">
          {TEAM_ADDRESSES.map((person) => (
            <label key={person.email} className="flex min-w-0 cursor-pointer items-start gap-3 rounded-xl border border-brand-border p-3 has-disabled:cursor-default has-disabled:bg-brand-cloud">
              <input type="checkbox" className="mt-1 size-4 shrink-0 accent-brand-ink" checked={form.recipients.includes(person.email)} disabled={invited.has(person.email)} onChange={(event) => set("recipients", event.target.checked ? [...form.recipients, person.email] : form.recipients.filter((email) => email !== person.email))} />
              <span className="min-w-0 text-sm"><span className="font-semibold text-brand-ink">{person.name}</span><span className="block text-xs text-brand-secondary">{person.position}</span><span className="block text-xs break-all text-brand-secondary">{person.email}</span></span>
            </label>
          ))}
        </div>
      </fieldset>
      <div className="grid gap-4 md:grid-cols-2">
        <div className="rounded-xl border border-brand-border p-4">
          <p className="text-sm font-semibold text-brand-ink">PDF for everybody <span className="font-normal text-brand-muted">(optional)</span></p>
          {form.attachment ? (
            <p className="mt-2 flex items-center justify-between gap-2 text-sm text-brand-secondary"><span className="min-w-0 break-all">{form.attachment.name}</span><Button type="button" variant="ghost" size="icon" aria-label="Remove the PDF" onClick={() => set("attachment", null)}><X aria-hidden /></Button></p>
          ) : (
            <label className="mt-2 flex h-11 cursor-pointer items-center justify-center gap-2 rounded-lg border border-dashed border-brand-border text-sm font-medium text-brand-ink focus-within:ring-3 focus-within:ring-ring/50 hover:bg-brand-cloud">
              {uploading ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <FileText className="size-4" aria-hidden />}{uploading ? "Uploading" : "Choose a PDF"}
              <input type="file" accept="application/pdf" className="sr-only" disabled={uploading || isDemo} onChange={(event) => void attach(event)} />
            </label>
          )}
          <p className="mt-2 text-xs text-brand-muted">It is attached to the invitation. At most 4 MB.</p>
        </div>
        <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-brand-border p-4">
          <input type="checkbox" className="mt-0.5 size-4 shrink-0 accent-brand-ink" checked={form.accessNote} onChange={(event) => set("accessNote", event.target.checked)} />
          <span className="text-sm text-brand-secondary"><span className="font-semibold text-brand-ink">Tell everybody about their dashboard access</span><span className="mt-1 block">Each person reads their own role in the admin dashboard, and that the access invitation comes in a separate email.</span></span>
        </label>
      </div>
      {problem ? <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-800">{problem}</p> : null}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" className="h-11 px-5" disabled={busy || uploading || isDemo}>{busy ? <Loader2 className="animate-spin" aria-hidden /> : null}{announced ? "Save and Tell Everybody" : "Save Meeting"}</Button>
        <Button type="button" variant="outline" className="h-11 px-5" disabled={busy} onClick={onClose}>Close</Button>
      </div>
    </form>
  );
}

/** Decisions, one in each line, and tasks with a name and a date. Saving sends nothing. */
function NotesForm({ meeting, isDemo, onClose }: { meeting: MeetingWithDelivery; isDemo: boolean; onClose: () => void }) {
  const router = useRouter();
  const [decisions, setDecisions] = React.useState(meeting.decisions);
  const [tasks, setTasks] = React.useState<(MeetingTask & { key: number })[]>(() => meeting.tasks.map((task, key) => ({ ...task, key })));
  const [busy, setBusy] = React.useState(false);
  const [problem, setProblem] = React.useState<string | null>(null);
  const change = (key: number, patch: Partial<MeetingTask>) => setTasks((all) => all.map((task) => (task.key === key ? { ...task, ...patch } : task)));

  async function save(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setProblem(null);
    try {
      await requestJson(URL, jsonInit("POST", { action: "save_notes", id: meeting.id, notes: { decisions, tasks: tasks.map(({ what, who, until }) => ({ what, who, until })) } }), FAILED);
      toast.success("Saved. The notes are sent when you press Send Notes.");
      onClose();
      router.refresh();
    } catch (error) {
      setProblem(errorText(error, FAILED));
      setBusy(false);
    }
  }

  return (
    <form onSubmit={save} className="mt-4 flex flex-col gap-4 rounded-xl border border-brand-border p-4">
      <div className="flex flex-col gap-1.5"><Label htmlFor={`decisions-${meeting.id}`}>Decisions, one in each line</Label><Textarea id={`decisions-${meeting.id}`} rows={5} maxLength={4000} value={decisions} onChange={(event) => setDecisions(event.target.value)} /></div>
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1.5 text-sm font-medium text-brand-ink">Tasks</legend>
        {tasks.map((task) => (
          <div key={task.key} className="grid gap-2 rounded-lg bg-brand-cloud p-3 md:grid-cols-[minmax(0,1fr)_minmax(0,14rem)_10rem_auto] md:items-center">
            <Input aria-label="What has to be done" placeholder="What has to be done" className="h-10 bg-white" required maxLength={300} value={task.what} onChange={(event) => change(task.key, { what: event.target.value })} />
            <select aria-label="Who does it" required className="h-10 min-w-0 rounded-lg border border-brand-border bg-white px-3 text-sm text-brand-ink" value={task.who} onChange={(event) => change(task.key, { who: event.target.value })}>
              <option value="" disabled>Who does it?</option>
              {TEAM_ADDRESSES.map((person) => <option key={person.email} value={person.email}>{person.name} ({person.email.split("@")[0].split(".").at(-1)})</option>)}
            </select>
            <input aria-label="Until when" type="date" className="h-10 rounded-lg border border-brand-border bg-white px-3 text-sm text-brand-ink" value={task.until} onChange={(event) => change(task.key, { until: event.target.value })} />
            <Button type="button" variant="ghost" size="icon" aria-label="Remove this task" onClick={() => setTasks((all) => all.filter((one) => one.key !== task.key))}><X aria-hidden /></Button>
          </div>
        ))}
        <Button type="button" variant="outline" className="h-10 w-fit px-4" onClick={() => setTasks((all) => [...all, { key: Math.max(-1, ...all.map((task) => task.key)) + 1, what: "", who: "", until: "" }])}><Plus aria-hidden /> Add a Task</Button>
      </fieldset>
      {problem ? <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-800">{problem}</p> : null}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" className="h-10 px-4" disabled={busy || isDemo}>{busy ? <Loader2 className="animate-spin" aria-hidden /> : null}Save Notes</Button>
        <Button type="button" variant="outline" className="h-10 px-4" disabled={busy} onClick={onClose}>Close</Button>
      </div>
    </form>
  );
}
