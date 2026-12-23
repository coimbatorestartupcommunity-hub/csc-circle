import { Eye, FileText } from "lucide-react";
import { SAMPLE_KINDS, SAMPLE_LABELS } from "@/lib/finance/sample-documents-meta";

/** Buttons that open sample receipt and report PDFs (made-up data) so the layouts can be checked before the event. */
export function SampleDocumentsPanel() {
  return (
    <section className="mb-8 rounded-2xl border border-slate-200/80 bg-white p-4 shadow-sm sm:p-5" aria-labelledby="sample-docs-title">
      <div className="flex items-center gap-2">
        <Eye className="size-4 text-teal-600" aria-hidden />
        <h2 id="sample-docs-title" className="text-sm font-semibold text-slate-900">Preview documents</h2>
      </div>
      <p className="mt-1 text-xs text-slate-500">
        Open a sample of each PDF to check how it looks. They use made-up data: nothing is saved and nothing is sent to anyone.
      </p>
      <div className="mt-3 grid gap-2 sm:grid-cols-3">
        {SAMPLE_KINDS.map((kind) => (
          <a
            key={kind}
            href={`/api/admin/payments/samples/${kind}`}
            target="_blank"
            rel="noreferrer"
            className="flex items-start gap-2.5 rounded-xl border border-slate-200 p-3 transition hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-600"
          >
            <FileText className="mt-0.5 size-4 shrink-0 text-slate-500" aria-hidden />
            <span className="min-w-0">
              <span className="block text-xs font-semibold text-slate-900">{SAMPLE_LABELS[kind].title}</span>
              <span className="mt-0.5 block text-[11px] leading-snug text-slate-500">{SAMPLE_LABELS[kind].description}</span>
            </span>
          </a>
        ))}
      </div>
    </section>
  );
}
