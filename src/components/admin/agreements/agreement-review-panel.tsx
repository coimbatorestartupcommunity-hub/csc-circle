import { AlertTriangle, CheckCircle2, CircleHelp } from "lucide-react";
import { buildAgreementReview, summariseReview, type ReviewStatus } from "@/lib/agreements/review";
import type { DigitalAgreementRow } from "@/lib/agreements/db";

const STATUS_STYLE: Record<ReviewStatus, { label: string; cls: string; Icon: typeof CheckCircle2 }> = {
  ok: { label: "Looks complete", cls: "text-emerald-700", Icon: CheckCircle2 },
  confirm: { label: "Confirm before sending", cls: "text-amber-700", Icon: CircleHelp },
  missing: { label: "Missing", cls: "text-rose-700", Icon: AlertTriangle },
};

/** Server component: pre-send checklist shown above the PDF preview. */
export function AgreementReviewPanel({ agreement, logos }: { agreement: DigitalAgreementRow; logos: { name: string; hasLogo: boolean }[] }) {
  const groups = buildAgreementReview(agreement, logos);
  const { missing, confirm } = summariseReview(groups);
  const isDraft = agreement.status === "draft";

  return (
    <section aria-labelledby="agreement-review-title" className="rounded-2xl border border-brand-border bg-white shadow-xs">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-brand-border bg-brand-cloud/60 px-4 py-2.5">
        <h2 id="agreement-review-title" className="text-xs font-semibold text-brand-ink">
          Review before sending
        </h2>
        <p className="text-[11px] text-brand-muted">
          {missing} missing · {confirm} to confirm
          {isDraft ? " · nothing is sent until you click Send for Signing" : ""}
        </p>
      </div>
      <div className="grid gap-5 p-4 md:grid-cols-2">
        {groups.map((group) => (
          <div key={group.title}>
            <h3 className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-brand-muted">{group.title}</h3>
            <ul className="space-y-2.5">
              {group.items.map((item) => {
                const { label, cls, Icon } = STATUS_STYLE[item.status];
                return (
                  <li key={item.id} className="text-xs">
                    <div className="flex items-start gap-2">
                      <Icon className={`mt-0.5 size-3.5 shrink-0 ${cls}`} aria-hidden="true" />
                      <div className="min-w-0">
                        <p className="font-semibold text-brand-ink">
                          {item.label} <span className="sr-only">({label})</span>
                        </p>
                        <p className="break-words text-brand-secondary">{item.value}</p>
                        {item.note ? <p className={`mt-0.5 text-[11px] ${cls}`}>{item.note}</p> : null}
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </div>
    </section>
  );
}
