"use client";

import * as React from "react";
import Image from "next/image";
import Link from "next/link";
import { ArrowUpRight, Building2, Loader2, MapPin, Search, UsersRound } from "lucide-react";
import { toast } from "sonner";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { MEMBER_GROUPS, type MemberGroup } from "@/lib/content/member-groups";
import { designationLabels } from "@/lib/content/member-taxonomy";
import { topicList, TOPICS } from "@/lib/content/topics";
import { errorText, requestJson } from "@/lib/client/request";
import type { DiscoverableMember, MemberFilters } from "@/lib/services/member/discoverable";
import type { MemberDesignation } from "@/types/member";

type Answer = { members: DiscoverableMember[]; total: number; hasMore: boolean };
type Choice = { q: string; group: MemberGroup; looking: string; help: string; city: string; industry: string; skill: string };
const EVERYBODY: Choice = { q: "", group: "all", looking: "", help: "", city: "", industry: "", skill: "" };
const FAILED = "Member profiles are unavailable. Please try again.";
const FIELD = "h-11 w-full min-w-0 rounded-xl border border-brand-border bg-white px-3 text-sm text-brand-ink focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/50";

const load = (choice: Choice, offset: number, signal?: AbortSignal) => {
  const query = new URLSearchParams({ offset: String(offset) });
  for (const [name, value] of Object.entries(choice)) if (value && value !== "all") query.set(name, value);
  return requestJson<Answer>(`/api/members?${query}`, { cache: "no-store", signal }, FAILED);
};
const roleOf = (designation: string | null) => (designation ? designationLabels[designation as MemberDesignation] ?? designation.replaceAll("_", " ") : null);
const initials = (name: string) => name.split(/\s+/).slice(0, 2).map((part) => part[0]?.toUpperCase()).join("");

/** The list of CSC profiles with search and filters. The database narrows the list down, so every member can be found. */
export function CommunityMemberDirectory({ initial, filters }: { initial: Answer | null; filters: MemberFilters }) {
  const [choice, setChoice] = React.useState(EVERYBODY);
  const [answer, setAnswer] = React.useState<Answer | null>(initial);
  const [busy, setBusy] = React.useState(initial === null);
  const [loadingMore, setLoadingMore] = React.useState(false);
  const [error, setError] = React.useState("");
  const first = React.useRef(initial !== null);
  const set = (patch: Partial<Choice>) => setChoice((current) => ({ ...current, ...patch }));
  const changed = Object.entries(choice).some(([name, value]) => value !== EVERYBODY[name as keyof Choice]);

  React.useEffect(() => {
    // The first page came with the website.
    if (first.current) { first.current = false; return; }
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setBusy(true);
      setError("");
      try {
        setAnswer(await load(choice, 0, controller.signal));
      } catch (cause) {
        if (controller.signal.aborted) return;
        setAnswer(null);
        setError(errorText(cause, FAILED));
      }
      if (!controller.signal.aborted) setBusy(false);
    }, 250);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [choice]);

  async function more() {
    if (!answer) return;
    setLoadingMore(true);
    try {
      const next = await load(choice, answer.members.length);
      const seen = new Set(answer.members.map((member) => member.member_id));
      setAnswer({ ...next, members: [...answer.members, ...next.members.filter((member) => !seen.has(member.member_id))] });
    } catch (cause) {
      toast.error(errorText(cause, FAILED));
    } finally {
      setLoadingMore(false);
    }
  }

  // A filter appears as soon as at least one member has filled in that detail.
  const selects = [
    { key: "help" as const, label: "Can help with", options: filters.canHelpWith.map((topic) => [topic, TOPICS[topic]] as const) },
    { key: "looking" as const, label: "Is looking for", options: filters.lookingFor.map((topic) => [topic, TOPICS[topic]] as const) },
    { key: "city" as const, label: "City", options: filters.cities.map((name) => [name, name] as const) },
    { key: "industry" as const, label: "Area of work", options: filters.industries.map((name) => [name, name] as const) },
    { key: "skill" as const, label: "Skill", options: filters.skills.map((name) => [name, name] as const) },
  ].filter((select) => select.options.length);

  return (
    <div className="mx-auto flex w-full min-w-0 max-w-5xl flex-col gap-5">
      <label className="relative block w-full min-w-0">
        <Search className="pointer-events-none absolute top-1/2 left-4 size-5 -translate-y-1/2 text-brand-muted" aria-hidden />
        <Input type="search" value={choice.q} onChange={(event) => set({ q: event.target.value })} placeholder="Search by name, startup, skill or city" aria-label="Search CSC members" className="h-12 w-full rounded-2xl bg-white pr-4 pl-12 text-sm ring-1 ring-brand-border/80 sm:h-14 sm:text-base" />
      </label>

      <div role="group" aria-label="Group" className="flex flex-wrap gap-2">
        {(Object.keys(MEMBER_GROUPS) as MemberGroup[]).map((group) => (
          <button key={group} type="button" aria-pressed={choice.group === group} onClick={() => set({ group })} className={cn("min-h-9 rounded-full px-3.5 py-1.5 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/50 sm:text-sm", choice.group === group ? "bg-brand-ink text-brand-white" : "bg-brand-cloud text-brand-secondary hover:bg-brand-border/60 hover:text-brand-ink")}>{MEMBER_GROUPS[group].label}</button>
        ))}
      </div>

      {selects.length ? (
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {selects.map((select) => (
            <select key={select.key} aria-label={select.label} className={FIELD} value={choice[select.key]} onChange={(event) => set({ [select.key]: event.target.value })}>
              <option value="">{select.label}: all</option>
              {select.options.map(([value, label]) => <option key={value} value={value}>{select.label}: {label}</option>)}
            </select>
          ))}
        </div>
      ) : null}

      <div className="flex min-h-9 flex-wrap items-center justify-between gap-2 text-sm text-brand-secondary" aria-live="polite">
        <p>{answer && !busy ? `${answer.total} ${answer.total === 1 ? "member" : "members"}${changed ? " found" : ""}` : ""}</p>
        {changed ? <Button type="button" variant="ghost" className="h-9 px-3" onClick={() => setChoice(EVERYBODY)}>Show Everybody</Button> : null}
      </div>

      {busy ? (
        <div className="flex justify-center py-12" role="status"><Loader2 className="size-6 animate-spin text-brand-accent" aria-hidden /><span className="sr-only">Loading profiles</span></div>
      ) : error ? (
        <p role="alert" className="rounded-2xl bg-amber-50 p-5 text-sm text-amber-900">{error}</p>
      ) : answer?.members.length ? (
        <ul className="grid min-w-0 gap-3 md:grid-cols-2">{answer.members.map((member) => <MemberCard key={member.member_id} member={member} />)}</ul>
      ) : (
        <section className="rounded-2xl bg-white p-10 text-center ring-1 ring-brand-border">
          <UsersRound className="mx-auto size-8 text-brand-muted" aria-hidden />
          <h2 className="mt-3 font-semibold text-brand-ink">No member fits these choices</h2>
          <p className="mt-1 text-sm text-brand-muted">Try fewer filters or another word.</p>
        </section>
      )}

      {!busy && !error && answer?.hasMore ? (
        <Button type="button" variant="outline" className="mx-auto h-11 px-6" disabled={loadingMore} onClick={() => void more()}>{loadingMore ? <Loader2 className="animate-spin" aria-hidden /> : null}Show More Profiles</Button>
      ) : null}
    </div>
  );
}

function MemberCard({ member }: { member: DiscoverableMember }) {
  const role = roleOf(member.designation);
  return (
    <li className="group relative flex min-w-0 flex-col gap-3 rounded-2xl bg-white p-4 ring-1 ring-brand-border transition hover:shadow-md sm:p-5">
      <div className="flex min-w-0 items-start gap-3 sm:gap-4">
        <span className="relative flex size-14 shrink-0 items-center justify-center overflow-hidden rounded-full bg-brand-purple text-sm font-bold text-brand-ink ring-1 ring-brand-border sm:size-16">
          {member.has_photo ? <Image src={`/api/members/${member.member_id}/portrait`} alt="" fill unoptimized sizes="64px" className="object-cover" /> : initials(member.display_name)}
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="text-base leading-snug font-semibold break-words text-brand-ink">
            {/* The whole card opens the profile. */}
            <Link href={`/members/${member.member_id}`} className="outline-none after:absolute after:inset-0 after:rounded-2xl focus-visible:after:ring-3 focus-visible:after:ring-ring/50">{member.display_name}</Link>
          </h2>
          {role ? <p className="text-sm font-medium break-words text-brand-accent">{role}</p> : null}
          {member.city ? <p className="mt-0.5 flex items-center gap-1 text-sm text-brand-secondary"><MapPin className="size-3.5 shrink-0" aria-hidden />{member.city}</p> : null}
          {member.startup_name ? (
            <p className="mt-0.5 flex items-start gap-1.5 text-sm font-medium text-brand-ink">
              <Building2 className="mt-0.5 size-3.5 shrink-0 text-brand-muted" aria-hidden />
              {member.startup_slug
                ? <Link href={`/directory/${member.startup_slug}`} className="relative z-10 min-w-0 break-words underline underline-offset-4 hover:text-brand-accent">{member.startup_name}</Link>
                : <span className="min-w-0 break-words">{member.startup_name}</span>}
            </p>
          ) : null}
        </div>
        <ArrowUpRight className="size-4 shrink-0 text-brand-muted transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" aria-hidden />
      </div>
      {member.about_me ? <p className="line-clamp-2 text-sm leading-6 break-words text-brand-secondary">{member.about_me}</p> : null}
      {member.looking_for.length || member.can_help_with.length ? (
        <dl className="grid gap-1 rounded-xl bg-brand-cloud p-3 text-sm">
          {member.looking_for.length ? <div><dt className="inline font-semibold text-brand-ink">Looking for: </dt><dd className="inline text-brand-secondary">{topicList(member.looking_for)}</dd></div> : null}
          {member.can_help_with.length ? <div><dt className="inline font-semibold text-brand-ink">Can help with: </dt><dd className="inline text-brand-secondary">{topicList(member.can_help_with)}</dd></div> : null}
        </dl>
      ) : null}
      {member.skills.length ? <ul className="flex flex-wrap gap-1.5">{member.skills.slice(0, 5).map((skill) => <li key={skill} className="max-w-full rounded-full bg-brand-cloud px-2.5 py-0.5 text-xs break-words text-brand-secondary">{skill}</li>)}</ul> : null}
    </li>
  );
}
