"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Eye, EyeOff, Loader2, Mail, UserRoundCheck } from "lucide-react";
import { toast } from "sonner";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { errorText, jsonInit, requestJson } from "@/lib/client/request";
import { arrivalTime, canAsk, type SurveyPerson } from "@/lib/directory/types";
import { formatEventDate, formatEventTime } from "@/lib/format";

const URL = "/api/admin/directory";
const FAILED = "This did not work. Please try again.";
const CARD = "rounded-2xl bg-white p-5 ring-1 ring-brand-border sm:p-6";

type State = "agreed" | "asked" | "ask" | "declined" | "approve" | "hidden" | "own";
const STATES: Record<State, { label: string; look: string }> = {
  agreed: { label: "Agreed", look: "bg-emerald-50 text-emerald-800" },
  asked: { label: "Asked, no answer yet", look: "bg-amber-50 text-amber-900" },
  ask: { label: "Not asked yet", look: "bg-brand-cloud text-brand-secondary" },
  approve: { label: "Needs your approval", look: "bg-sky-50 text-sky-900" },
  declined: { label: "Said no", look: "bg-rose-50 text-rose-800" },
  hidden: { label: "Hidden by the team", look: "bg-rose-50 text-rose-800" },
  own: { label: "Has an own startup page", look: "bg-emerald-50 text-emerald-800" },
};
const stateOf = (person: SurveyPerson): State =>
  person.ownListing ? "own" : person.hidden ? "hidden" : person.choice === "no" ? "declined" : !person.approved ? "approve" : person.choice === "yes" ? "agreed" : person.askedAt ? "asked" : "ask";

/** Who answered the member survey, whose card is in the Founder Directory, and who still has to be asked. */
export function SurveyPeople({ people, isDemo }: { people: SurveyPerson[]; isDemo: boolean }) {
  const router = useRouter();
  const [filter, setFilter] = React.useState<State | "">("");
  const [busy, setBusy] = React.useState<string | null>(null);
  const [asking, setAsking] = React.useState(false);
  const waiting = people.filter((person) => canAsk(person) && person.askedTimes === 0);
  const present = (Object.keys(STATES) as State[]).filter((state) => people.some((person) => stateOf(person) === state));
  const found = people.filter((person) => !filter || stateOf(person) === filter);

  async function run(body: object, id: string, done: (answer: { sent?: number; failed?: string[]; arrivesAt?: string | null }) => string) {
    setBusy(id);
    try {
      const answer = await requestJson<{ sent?: number; failed?: string[]; arrivesAt?: string | null }>(URL, jsonInit("POST", body), FAILED);
      if (answer.failed?.length) toast.error(`These emails could not be sent: ${answer.failed.join(", ")}`);
      if (answer.sent !== 0) toast.success(done(answer));
      setAsking(false);
      router.refresh();
    } catch (error) {
      toast.error(errorText(error, FAILED));
    } finally {
      setBusy(null);
    }
  }
  const sentText = (answer: { sent?: number; arrivesAt?: string | null }) =>
    `${answer.sent} ${answer.sent === 1 ? "email" : "emails"} sent.${answer.arrivesAt ? ` They arrive at ${formatEventTime(answer.arrivesAt)}.` : ""}`;
  const later = asking ? arrivalTime() : null;

  return (
    <div className="flex flex-col gap-6">
      <section className={cn(CARD, "flex flex-col gap-4")}>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-base font-semibold text-brand-ink">{people.filter((person) => person.shown || person.ownListing).length} of {people.length} people are in the Founder Directory</h2>
            <p className="mt-1 max-w-2xl text-sm leading-6 text-brand-secondary">Members appear with what their public CSC Profile shows. The startup, industry, stage and description from the survey appear after the person has agreed.</p>
          </div>
          <Button type="button" className="h-11 shrink-0 px-5" disabled={isDemo || busy !== null || !waiting.length} onClick={() => setAsking(true)}><Mail aria-hidden /> {waiting.length ? `Ask ${waiting.length} ${waiting.length === 1 ? "Person" : "People"}` : "Everybody Was Asked"}</Button>
        </div>
        <div className="flex flex-wrap gap-2" role="group" aria-label="Show only">
          {present.map((state) => (
            <button key={state} type="button" aria-pressed={filter === state} onClick={() => setFilter(filter === state ? "" : state)} className={cn("rounded-full px-3 py-1.5 text-xs font-semibold ring-1 transition", filter === state ? "bg-brand-ink text-white ring-brand-ink" : "bg-white text-brand-secondary ring-brand-border hover:bg-brand-cloud")}>
              {STATES[state].label} ({people.filter((person) => stateOf(person) === state).length})
            </button>
          ))}
        </div>
      </section>

      <ul className="grid gap-4 lg:grid-cols-2">
        {found.map((person) => {
          const state = stateOf(person);
          return (
            <li key={person.id} className={cn(CARD, "flex min-w-0 flex-col gap-4")}>
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <h3 className="font-semibold break-words text-brand-ink">{person.name}</h3>
                  <p className="text-sm break-words text-brand-secondary">{[person.business, person.city].filter(Boolean).join(", ")}</p>
                  <p className="mt-1 text-xs break-all text-brand-muted">{person.email}</p>
                </div>
                <span className={cn("shrink-0 rounded-full px-2.5 py-0.5 text-xs font-semibold", STATES[state].look)}>{STATES[state].label}</span>
              </div>
              <p className="text-xs leading-5 text-brand-secondary">
                {person.isMember ? "Active member with a public CSC Profile" : person.hasAccount ? "Has an account, but no public CSC Profile" : "Has no CSC account yet"}. Answered the survey on {formatEventDate(person.answeredAt)}.
                {person.askedAt ? ` Asked on ${formatEventDate(person.askedAt)}${person.askedTimes > 1 ? `, ${person.askedTimes} times` : ""}.` : ""}
                {person.choiceAt ? ` Decided on ${formatEventDate(person.choiceAt)}.` : ""}
              </p>
              <div className="mt-auto flex flex-wrap items-center gap-2 border-t border-brand-border pt-4">
                <span className="mr-auto text-xs font-semibold text-brand-ink">{person.shown || person.ownListing ? "In the directory" : "Not in the directory"}</span>
                {busy === person.id ? <Loader2 className="size-4 animate-spin" aria-label="Saving" /> : null}
                <Button variant="outline" className="h-9 px-3" render={<Link href={`/admin/community-data/${person.id}`} />} nativeButton={false}>Answers</Button>
                {state === "approve" ? <Button type="button" className="h-9 px-3" disabled={isDemo || busy !== null} onClick={() => void run({ action: "approve", id: person.id }, person.id, () => "Approved.")}><UserRoundCheck aria-hidden /> Approve</Button> : null}
                {canAsk(person) ? <Button type="button" variant="outline" className="h-9 px-3" disabled={isDemo || busy !== null} onClick={() => void run({ action: "ask", ids: [person.id] }, person.id, sentText)}><Mail aria-hidden /> {person.askedAt ? "Ask Again" : "Ask"}</Button> : null}
                {state === "own" || state === "approve" ? null : <Button type="button" variant="outline" className="h-9 px-3" disabled={isDemo || busy !== null} onClick={() => void run({ action: person.hidden ? "show" : "hide", id: person.id }, person.id, () => (person.hidden ? "The card can be shown again." : "The card is hidden."))}>{person.hidden ? <Eye aria-hidden /> : <EyeOff aria-hidden />} {person.hidden ? "Show" : "Hide"}</Button>}
              </div>
            </li>
          );
        })}
      </ul>

      <Dialog open={asking} onOpenChange={(open) => { if (!open && !busy) setAsking(false); }}>
        <DialogContent className="gap-0 p-0 sm:max-w-md">
          <div className="flex flex-col gap-2 px-6 pt-6 pb-4">
            <DialogTitle className="pr-8 text-lg font-bold text-balance text-brand-ink">Ask {waiting.length} {waiting.length === 1 ? "person" : "people"} by email?</DialogTitle>
            <DialogDescription className="text-sm leading-6 text-brand-secondary">Everybody gets a link to the own card, can change the text, and says yes or no. {later ? `It is night now, so the emails arrive on ${formatEventDate(later.toISOString())} at ${formatEventTime(later.toISOString())}.` : "The emails arrive at once."}</DialogDescription>
          </div>
          <div className="flex flex-col-reverse gap-2 border-t border-brand-border p-4 sm:flex-row sm:justify-end">
            <DialogClose disabled={busy !== null} render={<Button variant="outline" className="h-10 px-4" />}>Go Back</DialogClose>
            <Button type="button" className="h-10 px-4" disabled={busy !== null} onClick={() => void run({ action: "ask", ids: null }, "all", sentText)}>{busy === "all" ? <Loader2 className="animate-spin" aria-hidden /> : <Mail aria-hidden />} Send the Emails</Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
