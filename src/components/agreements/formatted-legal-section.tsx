"use client";

import * as React from "react";
import { emphasise, splitClause } from "@/lib/agreements/emphasis";
import type { AgreementSection } from "@/lib/agreements/templates";

export function FormattedLegalClause({ clause, names }: { clause: string; names?: string[] }) {
  const { number: prefix, title: colonTitle, body } = splitClause(clause);

  return (
    <div className="group relative flex items-start gap-3 rounded-xl border border-brand-border/60 bg-white p-3.5 shadow-2xs transition-all hover:border-brand-accent/50 hover:bg-blue-50/20 hover:shadow-xs">
      {/* Numbered Pill / Bullet Badge */}
      {prefix ? (
        <span className="mt-0.5 inline-flex shrink-0 items-center justify-center rounded-md border border-brand-accent/30 bg-blue-50 px-2 py-0.5 font-mono text-[11px] font-bold text-brand-accent shadow-2xs">
          {prefix}
        </span>
      ) : (
        <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-brand-accent" />
      )}

      {/* Clause Content */}
      <div className="min-w-0 flex-1 text-xs leading-relaxed text-brand-secondary [overflow-wrap:anywhere] sm:text-[13px]">
        {colonTitle && (
          <strong className="mr-1.5 font-bold text-brand-ink text-xs sm:text-[13px]">
            {colonTitle}
          </strong>
        )}
        <span className="font-normal text-slate-700 leading-relaxed">
          {emphasise(body, names).map((run, index) => run.strong ? <strong key={index} className="font-bold text-brand-ink">{run.text}</strong> : <React.Fragment key={index}>{run.text}</React.Fragment>)}
        </span>
      </div>
    </div>
  );
}

/** One section of an agreement. `names` are the people, organisations and events that are shown in bold. */
export function FormattedLegalSection({ section, names }: { section: AgreementSection; names?: string[] }) {
  return (
    <section className="flex flex-col gap-2.5">
      {/* Section Header Bar */}
      <div className="flex items-center justify-between gap-3 rounded-lg border border-brand-border/70 bg-brand-cloud/60 p-2.5 px-3.5 shadow-2xs">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="h-4 w-1 shrink-0 rounded-full bg-brand-accent" />
          <h2 className="text-xs font-bold uppercase tracking-wider text-brand-ink sm:text-[13px]">
            {section.heading}
          </h2>
        </div>
        <span className="shrink-0 whitespace-nowrap rounded-full border border-brand-border/70 bg-white px-2 py-0.5 text-[10px] font-medium text-brand-muted">
          {section.clauses.length} {section.clauses.length === 1 ? "Clause" : "Clauses"}
        </span>
      </div>

      {/* Section Clauses List */}
      <div className="flex flex-col gap-2 pl-1 sm:pl-2">
        {section.clauses.map((clause, idx) => (
          <FormattedLegalClause key={idx} clause={clause} names={names} />
        ))}
      </div>
    </section>
  );
}
