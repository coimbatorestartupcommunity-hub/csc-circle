"use client";

import * as React from "react";
import Link from "next/link";
import { Handshake, Loader2, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { TopicChoice } from "@/components/member/topic-choice";
import { Button } from "@/components/ui/button";
import { errorText, jsonInit, requestJson } from "@/lib/client/request";
import { topicList, type Topic } from "@/lib/content/topics";
import type { IntroductionState } from "@/lib/events/introductions-store";

const URL = "/api/events/introductions";
const FAILED = "This did not work. Please try again.";

/** "Meet the right people": a guest says what they look for, and finds three people at the event after the check-in. */
export function EventIntroductions({ registrationId }: { registrationId: string }) {
  const [state, setState] = React.useState<IntroductionState | null>(null);
  const [looking, setLooking] = React.useState<Topic[]>([]);
  const [help, setHelp] = React.useState<Topic[]>([]);
  const [editing, setEditing] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [problem, setProblem] = React.useState<string | null>(null);

  const show = React.useCallback((next: IntroductionState) => { setState(next); setLooking(next.lookingFor); setHelp(next.canHelpWith); setProblem(null); }, []);
  const refresh = React.useCallback(async () => {
    try {
      show((await requestJson<{ state: IntroductionState }>(`${URL}?registration=${registrationId}`, { cache: "no-store" }, FAILED)).state);
    } catch (error) {
      setProblem(errorText(error, FAILED));
    }
  }, [registrationId, show]);
  React.useEffect(() => { void Promise.resolve().then(refresh); }, [refresh]);
  // More guests arrive during the event.
  const waiting = Boolean(state?.joined && state.phase === "open" && !editing);
  React.useEffect(() => {
    if (!waiting) return;
    const timer = window.setInterval(() => { if (document.visibilityState === "visible") void refresh(); }, 60_000);
    return () => window.clearInterval(timer);
  }, [waiting, refresh]);

  async function save(body: object, done: string) {
    setBusy(true);
    try {
      show((await requestJson<{ state: IntroductionState }>(URL, jsonInit("POST", { ...body, registrationId }), FAILED)).state);
      setEditing(false);
      toast.success(done);
    } catch (error) {
      toast.error(errorText(error, FAILED));
    } finally {
      setBusy(false);
    }
  }

  if (!state) {
    if (!problem) return null;
    return <section className="mx-auto mt-6 flex w-full max-w-2xl flex-wrap items-center justify-between gap-3 rounded-2xl bg-white p-5 text-sm text-brand-secondary ring-1 ring-brand-border" role="alert">{problem}<Button type="button" variant="outline" className="h-9 px-3" onClick={() => void refresh()}><RefreshCw aria-hidden /> Try Again</Button></section>;
  }
  if (state.phase === "closed") return null;
  const form = !state.joined || editing;

  return (
    <section aria-labelledby="introductions" className="mx-auto mt-6 flex w-full max-w-2xl flex-col gap-4 rounded-2xl bg-white p-5 ring-1 ring-brand-border sm:p-6">
      <div className="flex items-start gap-3">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-brand-purple text-brand-ink"><Handshake className="size-5" aria-hidden /></span>
        <div className="min-w-0">
          <h2 id="introductions" className="text-lg font-semibold text-brand-ink">Meet the Right People</h2>
          <p className="mt-0.5 text-sm leading-6 text-brand-secondary">{state.people.length ? "Say hello to these guests. New people may appear while others check in." : "Tell us what you are looking for. After your check-in you see here which three guests you should meet."}</p>
        </div>
      </div>

      {form ? (
        <>
          <TopicChoice label="I am looking for" value={looking} onChange={setLooking} disabled={busy} />
          <TopicChoice label="I can help with" value={help} onChange={setHelp} disabled={busy} />
          <p className="text-xs leading-5 text-brand-muted">Your name and these choices are shown to the guests we introduce to you, and to the hosts of the event. You can stop at any time.</p>
          <div className="flex flex-wrap gap-2">
            <Button type="button" className="h-11 px-5" disabled={busy || !looking.length} onClick={() => void save({ action: "join", lookingFor: looking, canHelpWith: help }, "Saved. We will find the right people for you.")}>{busy ? <Loader2 className="animate-spin" aria-hidden /> : null}{state.joined ? "Save" : "Introduce Me"}</Button>
            {state.joined ? <Button type="button" variant="outline" className="h-11 px-5" disabled={busy} onClick={() => { setLooking(state.lookingFor); setHelp(state.canHelpWith); setEditing(false); }}>Close</Button> : null}
          </div>
        </>
      ) : (
        <>
          {state.people.length ? (
            <ol className="flex flex-col gap-3">
              {state.people.map((person) => (
                <li key={`${person.name}:${person.profileUrl}`} className="rounded-xl bg-brand-cloud p-4">
                  <p className="font-semibold break-words text-brand-ink">{person.profileUrl ? <Link href={person.profileUrl} className="underline underline-offset-4">{person.name}</Link> : person.name}</p>
                  {person.role || person.startup ? <p className="text-sm break-words text-brand-secondary">{[person.role, person.startup].filter(Boolean).join(", ")}</p> : null}
                  {person.reasons.map((reason) => <p key={reason} className="mt-1 text-sm text-brand-ink">{reason}</p>)}
                </li>
              ))}
            </ol>
          ) : <p className="rounded-xl bg-brand-cloud p-4 text-sm text-brand-ink">{state.checkedIn ? "You are the first guest here. This page looks for others every minute." : "You take part. The names appear here after your check-in."}</p>}
          <dl className="text-sm text-brand-secondary">
            <div><dt className="inline font-medium text-brand-ink">You are looking for: </dt><dd className="inline">{topicList(state.lookingFor)}</dd></div>
            {state.canHelpWith.length ? <div><dt className="inline font-medium text-brand-ink">You can help with: </dt><dd className="inline">{topicList(state.canHelpWith)}</dd></div> : null}
          </dl>
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="outline" className="h-10 px-4" disabled={busy} onClick={() => setEditing(true)}>Change</Button>
            <Button type="button" variant="ghost" className="h-10 px-4" disabled={busy} onClick={() => void save({ action: "leave" }, "You no longer take part.")}>Stop</Button>
          </div>
        </>
      )}
    </section>
  );
}
