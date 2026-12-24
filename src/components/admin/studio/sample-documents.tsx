import { ExternalLink, FileText } from "lucide-react";
import { SAMPLE_KINDS, SAMPLE_LABELS } from "@/lib/finance/sample-documents-meta";

/** Opens a sample of each payment PDF (made-up data), so the layouts can be checked before an event. */
export function SampleDocuments() {
  return (
    <section aria-label="Receipts and reports" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
      {SAMPLE_KINDS.map((kind) => (
        <a
          key={kind}
          href={`/api/admin/payments/samples/${kind}`}
          target="_blank"
          rel="noreferrer"
          className="flex h-full flex-col gap-3 rounded-2xl border border-brand-border bg-white p-5 transition hover:bg-brand-cloud/60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-accent"
        >
          <FileText className="size-5 text-brand-accent" aria-hidden />
          <span className="flex flex-1 flex-col gap-1">
            <span className="text-sm font-bold text-brand-ink">{SAMPLE_LABELS[kind].title}</span>
            <span className="text-xs leading-relaxed text-brand-secondary">{SAMPLE_LABELS[kind].description}</span>
          </span>
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-brand-accent">
            Open PDF <ExternalLink className="size-3.5" aria-hidden />
          </span>
        </a>
      ))}
    </section>
  );
}
