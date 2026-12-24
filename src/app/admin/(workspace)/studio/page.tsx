import { connection } from "next/server";
import { AdminPageHeader } from "@/components/admin/admin-page-header";
import { AgreementPdfStudio } from "@/components/admin/agreements/agreement-pdf-studio";
import { PageTabs, type PageTab } from "@/components/admin/page-tabs";
import { EmailStudio } from "@/components/admin/studio/email-studio";
import { SampleDocuments } from "@/components/admin/studio/sample-documents";
import { can, requireAdminPagePermission } from "@/lib/admin/gate";
import { buildEmailSample, EMAIL_SAMPLES, previewHtml } from "@/lib/notifications/email-samples";

export const metadata = { title: "Email & PDF Studio" };

/** One place to look at everything CSC sends out: emails, agreements, receipts and reports. Nothing here is sent to members. */
export default async function AdminStudioPage({ searchParams }: { searchParams: Promise<{ view?: string; email?: string }> }) {
  const { view, email } = await searchParams;
  const ctx = await requireAdminPagePermission(["settings.read", "payments.verify"]);

  const tabs: PageTab[] = [];
  if (can(ctx, "settings.read")) {
    tabs.push({ id: "emails", label: "Emails", href: "/admin/studio?view=emails" });
    tabs.push({ id: "agreements", label: "Agreements", href: "/admin/studio?view=agreements" });
  }
  if (can(ctx, "payments.verify")) tabs.push({ id: "payments", label: "Receipts & Reports", href: "/admin/studio?view=payments" });
  const active = tabs.find((tab) => tab.id === view)?.id ?? tabs[0].id;

  return (
    <>
      <AdminPageHeader
        title="Email & PDF Studio"
        description="See every email, agreement, receipt and report exactly as people receive it. Everything here uses made-up details."
        isDemo={ctx.mode === "preview"}
      />
      <PageTabs label="Studio" tabs={tabs} active={active} />
      {active === "emails" ? <Emails id={email} canSend={ctx.mode === "live"} /> : null}
      {active === "agreements" ? <AgreementPdfStudio /> : null}
      {active === "payments" ? <SampleDocuments /> : null}
    </>
  );
}

async function Emails({ id, canSend }: { id?: string; canSend: boolean }) {
  await connection(); // the sample dates are counted from today
  const chosen = EMAIL_SAMPLES.find((sample) => sample.id === id) ?? EMAIL_SAMPLES[0];
  const sample = await buildEmailSample(chosen.id).catch((error: unknown) => {
    console.error("[studio] email preview failed:", error instanceof Error ? error.message : "unknown error");
    return null;
  });
  if (!sample) {
    return (
      <p role="alert" className="rounded-2xl border border-red-200 bg-red-50 p-5 text-sm text-red-800">
        The email preview could not be built because the email settings of this website are incomplete. Maintenance Controls shows what is missing.
      </p>
    );
  }
  const { group, label, when, resend, message } = sample;
  return (
    <EmailStudio
      items={EMAIL_SAMPLES.map((item) => ({ id: item.id, group: item.group, label: item.label }))}
      selected={{ id: chosen.id, group, label, when, resend, subject: message.subject, html: previewHtml(message) }}
      canSend={canSend}
    />
  );
}
