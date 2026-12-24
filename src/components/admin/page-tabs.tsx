import Link from "next/link";
import { cn } from "cn";

export interface PageTab {
  id: string;
  label: string;
  href: string;
}

/** Switches between the parts of one admin page. The open part is in the address, so it can be linked to and survives a reload. */
export function PageTabs({ label, tabs, active }: { label: string; tabs: PageTab[]; active: string }) {
  if (tabs.length < 2) return null;
  return (
    <nav aria-label={label} className="mb-6 grid auto-cols-fr grid-flow-col gap-1 rounded-2xl bg-brand-cloud p-1 ring-1 ring-brand-border">
      {tabs.map((tab) => (
        <Link
          key={tab.id}
          href={tab.href}
          scroll={false}
          aria-current={tab.id === active ? "page" : undefined}
          className={cn(
            "flex min-h-11 min-w-0 items-center justify-center rounded-xl px-2 py-2 text-center text-xs font-semibold transition-colors sm:text-sm",
            tab.id === active ? "bg-white text-brand-ink shadow-xs ring-1 ring-brand-border" : "text-brand-muted hover:text-brand-ink",
          )}
        >
          {tab.label}
        </Link>
      ))}
    </nav>
  );
}
