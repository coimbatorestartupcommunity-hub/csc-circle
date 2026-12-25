import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { can, requireAdminPagePermission } from "@/lib/admin/gate";
import { AdminPageHeader } from "@/components/admin/admin-page-header";
import { Button } from "@/components/ui/button";
import { agreementsTable, type DigitalAgreementRow } from "@/lib/agreements/db";
import { read } from "@/lib/supabase/read";
import { AdminAgreementActions } from "@/components/admin/agreements/admin-agreement-actions";
import { AgreementReviewPanel } from "@/components/admin/agreements/agreement-review-panel";
import { DownloadButton, ReservedNotice } from "@/components/admin/reserved";
import { FormattedLegalSection } from "@/components/agreements/formatted-legal-section";
import { agreementLogos, withSigningLink } from "@/lib/agreements/record";
import { siteConfig } from "@/lib/content/site";
import { formatIndianDate, formatSignedTime } from "@/lib/agreements/dates";

export const instant = false;
export const metadata = { title: "Agreement Details — Admin" };

export default async function AdminAgreementDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const ctx = await requireAdminPagePermission("settings.read");
  const mayManage = can(ctx, "agreements.manage");
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();

  const data = await read(agreementsTable().select("*").eq("id", id).maybeSingle());
  if (!data) notFound();
  const agreement = withSigningLink(data as DigitalAgreementRow, mayManage);
  const signingUrl = mayManage ? `${siteConfig.url}/agreements/sign/${agreement.signing_token}` : "";

  return (
    <div className="space-y-6">
      <Button variant="outline" render={<Link href="/admin/agreements" />} className="gap-2">
        <ArrowLeft className="size-4" /> Back to Digital Agreements
      </Button>

      <AdminPageHeader
        title={agreement.title}
        description={`${agreement.reference_code} · ${agreement.recipient_name} (${agreement.recipient_email})`}
      />

      <ReservedNotice permission="agreements.manage" />

      <AdminAgreementActions
        id={agreement.id}
        signingUrl={signingUrl}
        status={agreement.status}
        recipientEmail={agreement.recipient_email}
      />

      <div className="grid gap-4 rounded-2xl border border-brand-border bg-white p-5 text-xs sm:grid-cols-2">
        <div>
          <p className="font-semibold text-brand-ink">Signing Link</p>
          <p className={mayManage ? "mt-1 break-all font-mono text-[11px] text-brand-muted" : "mt-1 text-brand-muted"}>{signingUrl || "Whoever has this link can sign, so it is only shown to the person who sends agreements."}</p>
        </div>
        <div>
          <p className="font-semibold text-brand-ink">Signature</p>
          {agreement.status === "signed" ? (
            <div className="mt-1 space-y-0.5 text-brand-secondary">
              <p>Signed by: {agreement.signed_name} ({agreement.signed_email})</p>
              <p>Signed on: {formatSignedTime(agreement.signed_at)}</p>
              <p>IP address: {agreement.signed_ip}</p>
              <p className="break-all">{agreement.amendments?.length ? "Seal of the current text" : "Seal"}: <span className="font-mono text-[10px]">{agreement.document_hash}</span></p>
            </div>
          ) : (
            <p className="mt-1 text-brand-muted">{agreement.status === "draft" ? "Draft: not sent yet. The signing link works only after you click Send for Signing." : agreement.status === "voided" ? "Cancelled." : agreement.opened_at ? `Not signed yet. The link was opened on ${formatSignedTime(agreement.opened_at)}.` : "Not signed yet. The link has not been opened."}</p>
          )}
        </div>
      </div>

      {agreement.amendments?.map((amendment) => (
        <section key={amendment.number} aria-label={`Amendment ${amendment.number}`} className="rounded-2xl border border-blue-200 bg-blue-50/60 p-5 text-xs text-brand-secondary">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-sm font-bold text-brand-ink">Amended on {formatIndianDate(amendment.amended_at)}</h2>
            {amendment.number === 1 ? (
              <DownloadButton size="sm" href={`/api/admin/agreements/${agreement.id}/pdf?version=original`} what="Downloading an agreement">Download Signed Original</DownloadButton>
            ) : null}
          </div>
          <p className="mt-2">Agreement of the other party confirmed by {amendment.confirmed_by}.</p>
          <p className="mt-1 break-all">{amendment.number === 1 ? "Seal of the signed original" : "Seal of the earlier text"}: <span className="font-mono text-[10px]">{amendment.previous.document_hash}</span></p>
          <ul className="mt-2 list-disc space-y-1 pl-5">
            {amendment.changes.map((change) => <li key={change}>{change}</li>)}
          </ul>
        </section>
      ))}

      {agreement.status === "draft" || agreement.status === "sent" || agreement.status === "opened" ? (
        <AgreementReviewPanel agreement={agreement} logos={(await agreementLogos(agreement)).map((l) => ({ name: l.name, hasLogo: Boolean(l.logo) }))} />
      ) : null}

      <div className="overflow-hidden rounded-2xl border border-brand-border bg-white shadow-xs">
        <div className="border-b border-brand-border bg-brand-cloud/60 px-4 py-2.5 text-xs font-semibold text-brand-ink">
          {can(ctx, "data.export") ? "PDF Preview" : "Text of the Agreement"}
        </div>
        {can(ctx, "data.export") ? (
          <iframe
            src={`/api/admin/agreements/${agreement.id}/pdf?view=1`}
            title={`PDF preview for ${agreement.reference_code}`}
            className="h-[760px] w-full bg-white"
          />
        ) : (
          <div className="flex flex-col gap-6 p-4 sm:p-6">
            {agreement.sections.map((section) => <FormattedLegalSection key={section.heading} section={section} names={[agreement.recipient_name, agreement.recipient_org].filter(Boolean)} />)}
          </div>
        )}
      </div>
    </div>
  );
}
