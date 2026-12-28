"use client";

import { Check } from "lucide-react";
import { cn } from "cn";
import { MAX_TOPICS, TOPIC_KEYS, TOPICS, type Topic } from "@/lib/content/topics";

/** Up to three topics to choose from a fixed list. */
export function TopicChoice({ label, value, onChange, disabled = false }: { label: string; value: Topic[]; onChange: (value: Topic[]) => void; disabled?: boolean }) {
  const full = value.length >= MAX_TOPICS;
  return (
    <fieldset disabled={disabled} className="min-w-0">
      <legend className="text-sm font-medium text-brand-ink">{label} <span className="font-normal text-brand-muted">(up to {MAX_TOPICS})</span></legend>
      <div className="mt-2 flex flex-wrap gap-2">
        {TOPIC_KEYS.map((topic) => {
          const on = value.includes(topic);
          return (
            <button
              key={topic}
              type="button"
              aria-pressed={on}
              disabled={disabled || (full && !on)}
              onClick={() => onChange(on ? value.filter((one) => one !== topic) : [...value, topic])}
              className={cn("inline-flex min-h-9 items-center gap-1.5 rounded-full px-3.5 py-1.5 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-default", on ? "bg-brand-ink text-brand-white" : "bg-brand-white text-brand-secondary ring-1 ring-brand-border hover:text-brand-ink disabled:opacity-50")}
            >
              {on ? <Check className="size-3.5" aria-hidden /> : null}{TOPICS[topic]}
            </button>
          );
        })}
      </div>
    </fieldset>
  );
}
