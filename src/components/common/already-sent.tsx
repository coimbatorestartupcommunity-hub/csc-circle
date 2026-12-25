"use client";

import type { ReactNode } from "react";
import { CheckCircle2 } from "lucide-react";

/** Stands in the place of a form that was sent and waits for the answer of the team. */
export function AlreadySent({ title, children, onOther, otherLabel }: { title: string; children: ReactNode; onOther?: () => void; otherLabel?: string }) {
  return (
    <div role="status" className="flex flex-col items-center gap-3 rounded-3xl border border-emerald-200 bg-emerald-50/80 p-8 text-center sm:p-10">
      <span className="flex size-14 items-center justify-center rounded-full bg-emerald-600 text-white">
        <CheckCircle2 className="size-7" aria-hidden />
      </span>
      <h3 className="mt-1 text-xl font-bold tracking-tight text-emerald-950">{title}</h3>
      <div className="max-w-lg space-y-2 text-sm leading-relaxed text-emerald-900">{children}</div>
      {onOther ? <button type="button" onClick={onOther} className="mt-2 min-h-11 px-3 text-xs font-semibold text-emerald-950 underline underline-offset-4">{otherLabel}</button> : null}
    </div>
  );
}
