import { can, requireAdminPagePermission } from "@/lib/admin/gate";
import { AdminPageHeader } from "@/components/admin/admin-page-header";
import { agreementsTable, type DigitalAgreementRow } from "@/lib/agreements/db";
import { read } from "@/lib/supabase/read";
import { AdminAgreementsClient } from "@/components/admin/agreements/admin-agreements-client";
import { ReservedNotice } from "@/components/admin/reserved";
import { withSigningLink } from "@/lib/agreements/record";
import { loadAgreementChoices } from "@/lib/agreements/choices";
import { siteConfig } from "@/lib/content/site";

export const instant = false;
export const metadata = { title: "Digital Agreements — Admin" };

export default async function AdminAgreementsPage() {
  const ctx = await requireAdminPagePermission("settings.read");
  let rows: DigitalAgreementRow[] = [];
  if (ctx.mode === "live") {
    const data = await read(agreementsTable()
      .select("*")
      .order("created_at", { ascending: false })
      .limit(100));
    rows = (data as DigitalAgreementRow[]).map((row) => withSigningLink(row, can(ctx, "agreements.manage")));
  }

  // Only the person who creates agreements needs the choices of the form.
  const choices = ctx.mode === "live" && can(ctx, "agreements.manage")
    ? await loadAgreementChoices().catch((err: unknown) => {
        console.error("[agreements] choices unavailable:", err instanceof Error ? err.message : "unknown error");
        return undefined;
      })
    : undefined;

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title="Digital Agreements & Leadership Charters"
        description="Create agreements, send them for signing and see who has signed. The signer gets the PDF by email."
      />
      <ReservedNotice permission="agreements.manage" />
      {ctx.mode === "live" && can(ctx, "agreements.manage") && !choices ? (
        <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">The saved organizations and events could not be loaded. Please reload the page before you create an agreement.</p>
      ) : null}
      <AdminAgreementsClient initialAgreements={rows} siteUrl={siteConfig.url} {...choices} />
    </div>
  );
}
