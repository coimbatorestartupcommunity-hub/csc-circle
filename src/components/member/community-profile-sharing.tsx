"use client";

import * as React from "react";
import Link from "next/link";
import { CheckCircle2, Eye, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { apiFetch, errorText } from "@/lib/client/request";

const DETAILS = [
  { key: "showPhoto", label: "Photo" },
  { key: "showCity", label: "City" },
  { key: "showRole", label: "Designation" },
  { key: "showAbout", label: "About me" },
  { key: "showSkills", label: "Skills" },
  { key: "showStartups", label: "Startup" },
  { key: "shareWhatsapp", label: "WhatsApp number" },
] as const;

type Choices = Record<(typeof DETAILS)[number]["key"], boolean> & { sharingEnabled: boolean };
type SharingState = Choices & { eligible: boolean; reason: string | null };

const LOAD_ERROR = "Your directory choices could not be loaded. Please refresh the page.";
const SAVE_ERROR = "Your choices were not saved. Please try again.";

const pickChoices = (state: SharingState): Choices => ({
  sharingEnabled: state.sharingEnabled,
  ...(Object.fromEntries(DETAILS.map(({ key }) => [key, state[key]])) as Omit<Choices, "sharingEnabled">),
});

/** Lets a member decide what the public Member Directory shows. */
export function CommunityProfileSharing({ memberId }: { memberId: string }) {
  const [state, setState] = React.useState<SharingState | null>(null);
  const [choices, setChoices] = React.useState<Choices | null>(null);
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState("");
  const [notice, setNotice] = React.useState("");

  React.useEffect(() => {
    const controller = new AbortController();
    void (async () => {
      try {
        const response = await apiFetch("/api/member/community-sharing", { cache: "no-store", signal: controller.signal });
        const payload = await response.json();
        if (!response.ok) throw new Error(payload.error ?? LOAD_ERROR);
        setState(payload.state);
        setChoices(pickChoices(payload.state));
      } catch (cause) {
        if (!controller.signal.aborted) setError(errorText(cause, LOAD_ERROR));
      }
    })();
    return () => controller.abort();
  }, []);

  const changed = Boolean(state && choices && JSON.stringify(choices) !== JSON.stringify(pickChoices(state)));

  function choose(key: keyof Choices, value: boolean) {
    setNotice("");
    setChoices((current) => (current ? { ...current, [key]: value } : current));
  }

  async function save() {
    if (!state || !choices) return;
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const { sharingEnabled, ...preferences } = choices;
      const response = await apiFetch("/api/member/community-sharing", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ enabled: sharingEnabled, preferences }),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok || !payload.ok) throw new Error(payload.error ?? SAVE_ERROR);
      setState({ ...state, ...choices });
      setNotice(sharingEnabled ? "Saved. The Member Directory shows your choices now." : "Saved. Your profile is no longer in the Member Directory.");
    } catch (cause) {
      setError(errorText(cause, SAVE_ERROR));
    } finally {
      setSaving(false);
    }
  }

  const badge = !state ? null
    : !state.eligible ? { text: "Not listed yet", tone: "bg-amber-50 text-amber-900" }
    : state.sharingEnabled ? { text: "Listed", tone: "bg-emerald-50 text-emerald-800" }
    : { text: "Hidden", tone: "bg-brand-cloud text-brand-secondary" };

  return (
    <section id="community-sharing" className="scroll-mt-28 rounded-2xl bg-white p-5 ring-1 ring-brand-border sm:p-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="max-w-2xl">
          <p className="text-xs font-semibold uppercase tracking-[0.15em] text-brand-accent">Community visibility</p>
          <h2 className="mt-1 text-lg font-semibold text-brand-ink">CSC Member Directory</h2>
          <p className="mt-1 text-sm leading-6 text-brand-muted">
            Active members are listed in the public Member Directory. You decide what it shows. Your WhatsApp number stays private unless you tick it.
          </p>
        </div>
        {badge ? <span className={`w-fit shrink-0 rounded-full px-3 py-1 text-xs font-semibold ${badge.tone}`}>{badge.text}</span> : null}
      </div>

      {error ? <p role="alert" className="mt-4 rounded-xl bg-red-50 p-3 text-sm text-red-800">{error}</p> : null}
      {notice ? <p role="status" className="mt-4 rounded-xl bg-emerald-50 p-3 text-sm text-emerald-900">{notice}</p> : null}

      {!state || !choices ? (
        error ? null : <p className="mt-5 flex items-center gap-2 text-sm text-brand-muted"><Loader2 className="size-4 animate-spin" /> Loading your choices…</p>
      ) : !state.eligible ? (
        <div className="mt-5 flex flex-col gap-3 rounded-xl bg-amber-50 p-4 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-sm leading-6 text-amber-950">{state.reason ?? "Your profile appears in the Member Directory when your CSC membership is active."}</p>
          <Button variant="outline" render={<Link href="/profile/claim" />} className="shrink-0">View Membership Status</Button>
        </div>
      ) : (
        <>
          <label className="mt-5 flex cursor-pointer items-center justify-between gap-4 rounded-xl bg-brand-cloud/60 p-4 text-sm font-semibold text-brand-ink ring-1 ring-brand-border">
            Show my profile in the Member Directory
            <input
              type="checkbox"
              checked={choices.sharingEnabled}
              onChange={(event) => choose("sharingEnabled", event.target.checked)}
              className="size-5 shrink-0 accent-[var(--brand-accent)]"
            />
          </label>
          <fieldset disabled={!choices.sharingEnabled} className="mt-3 disabled:opacity-50">
            <legend className="sr-only">Details shown in the Member Directory</legend>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {DETAILS.map(({ key, label }) => (
                <label key={key} className="flex min-h-11 cursor-pointer items-center justify-between gap-3 rounded-xl px-4 text-sm text-brand-secondary ring-1 ring-brand-border">
                  {label}
                  <input
                    type="checkbox"
                    checked={choices[key]}
                    onChange={(event) => choose(key, event.target.checked)}
                    className="size-4 shrink-0 accent-[var(--brand-accent)]"
                  />
                </label>
              ))}
            </div>
          </fieldset>
          <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            {state.sharingEnabled ? (
              <Button variant="outline" render={<Link href={`/members/${memberId}`} />} className="gap-2"><Eye className="size-4" /> View My Public Profile</Button>
            ) : null}
            <Button onClick={() => void save()} disabled={saving || !changed} className="gap-2">
              {saving ? <Loader2 className="size-4 animate-spin" /> : <CheckCircle2 className="size-4" />} Save Choices
            </Button>
          </div>
        </>
      )}
    </section>
  );
}
