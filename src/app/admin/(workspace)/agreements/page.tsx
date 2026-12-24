import { can, requireAdminPagePermission } from "@/lib/admin/gate";
import { AdminPageHeader } from "@/components/admin/admin-page-header";
import { agreementsTable, type DigitalAgreementRow } from "@/lib/agreements/db";
import { AdminAgreementsClient } from "@/components/admin/agreements/admin-agreements-client";
import { ReservedNotice } from "@/components/admin/reserved";
import { withSigningLink } from "@/lib/agreements/record";
import { siteConfig } from "@/lib/content/site";

export const instant = false;
export const metadata = { title: "Digital Agreements — Admin" };

export default async function AdminAgreementsPage() {
  const ctx = await requireAdminPagePermission("settings.read");
  let rows: DigitalAgreementRow[] = [];
  if (ctx.mode === "live") {
    const { data } = await agreementsTable()
      .select("*")
      .order("created_at", { ascending: false })
      .limit(100);
    rows = ((data ?? []) as DigitalAgreementRow[]).map((row) => withSigningLink(row, can(ctx, "agreements.manage")));
  }

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title="Digital Agreements & Leadership Charters"
        description="Create agreements, send them for signing and see who has signed. The signer gets the PDF by email."
      />
      <ReservedNotice permission="agreements.manage" />
      <AdminAgreementsClient initialAgreements={rows} siteUrl={siteConfig.url} />
    </div>
  );
}
