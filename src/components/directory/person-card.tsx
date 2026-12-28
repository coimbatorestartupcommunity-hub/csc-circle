"use client";

import * as React from "react";
import Image from "next/image";
import Link from "next/link";
import { BadgeCheck, ExternalLink, MapPin } from "lucide-react";
import { HoverLiftCard } from "@/components/motion";
import type { DirectoryPerson } from "@/lib/directory/types";
import { displayHost, initials } from "@/lib/format";

/** A person of the community in the Founder Directory. Missing details are left out, never invented. */
export function PersonCard({ person, preview = false }: { person: DirectoryPerson; preview?: boolean }) {
  const [photoFailed, setPhotoFailed] = React.useState(false);
  const tags = [person.industry, person.stage].filter((one): one is string => Boolean(one));
  const card = (
    <article className="flex h-full w-full min-w-0 flex-col gap-4 rounded-3xl bg-brand-white p-6 ring-1 ring-brand-border">
      <div className="flex min-w-0 items-center gap-4">
        <span className="relative flex size-16 shrink-0 items-center justify-center overflow-hidden rounded-full bg-brand-purple text-lg font-bold text-brand-ink ring-1 ring-brand-border" aria-hidden>
          {person.photoUrl && !photoFailed ? <Image src={person.photoUrl} alt="" fill unoptimized sizes="64px" className="object-cover" onError={() => setPhotoFailed(true)} /> : initials(person.name)}
        </span>
        <div className="min-w-0">
          <h3 className="text-lg leading-snug font-semibold [overflow-wrap:anywhere] text-brand-ink">{person.name}</h3>
          {person.role ? <p className="text-sm text-brand-muted">{person.role}</p> : null}
        </div>
      </div>
      {person.business ? <p className="text-sm font-semibold [overflow-wrap:anywhere] text-brand-ink">{person.business}</p> : null}
      <ul className="flex flex-wrap items-center gap-1.5">
        {person.memberId ? <li className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-800 ring-1 ring-emerald-200"><BadgeCheck className="size-3.5" aria-hidden /> CSC Member</li> : null}
        {tags.map((tag) => <li key={tag} className="rounded-full bg-brand-cloud px-2.5 py-1 text-xs font-medium [overflow-wrap:anywhere] text-brand-secondary">{tag}</li>)}
      </ul>
      {person.about ? <p className="line-clamp-5 text-sm leading-relaxed [overflow-wrap:anywhere] text-brand-secondary">{person.about}</p> : null}
      {person.city || person.website ? (
        <ul className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-sm">
          {person.city ? <li className="inline-flex items-center gap-1.5 text-brand-secondary"><MapPin className="size-4 shrink-0" aria-hidden /> {person.city}</li> : null}
          {person.website ? <li className="min-w-0"><a href={person.website} target="_blank" rel="noopener noreferrer nofollow" className="inline-flex items-center gap-1.5 font-medium break-all text-brand-accent underline-offset-4 hover:underline"><ExternalLink className="size-4 shrink-0" aria-hidden /> {displayHost(person.website) ?? "Website"}</a></li> : null}
        </ul>
      ) : null}
      {person.memberId && !preview ? <Link href={`/members/${person.memberId}`} className="mt-auto inline-flex min-h-11 items-center justify-center rounded-xl bg-brand-ink px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-brand-ink/90 focus-visible:ring-3 focus-visible:ring-ring/50">View CSC Profile</Link> : null}
    </article>
  );
  return preview ? card : <HoverLiftCard>{card}</HoverLiftCard>;
}
