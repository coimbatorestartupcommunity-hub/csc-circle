import type { Metadata } from "next";
import { connection } from "next/server";
import { AdminPageHeader } from "@/components/admin/admin-page-header";
import { PartnerContacts } from "@/components/admin/partner-contacts";
import { requireAdminPagePermission } from "@/lib/admin/gate";
import { TEAM_MEETING_ACCESS } from "@/lib/admin/permissions";
import { listPartners } from "@/lib/partners/store";
import { nowMs, toIstInput } from "@/lib/time";

export const metadata: Metadata = { title: "Partner Contacts" };
// Every request shows the list as it is now.
export const instant = false;

/** Communities, colleges and companies the team wants to work with, and how far the talks are. */
export default async function AdminPartnersPage() {
  await connection();
  const live = (await requireAdminPagePermission(TEAM_MEETING_ACCESS)).mode === "live";
  const contacts = live
    ? await listPartners().catch((error: unknown) => {
        console.error("[admin/partners]", error instanceof Error ? error.message : "unknown error");
        return null;
      })
    : [];

  return (
    <>
      <AdminPageHeader title="Partner Contacts" description="Communities, incubators, colleges and companies we want to work with, and how far the talks are." isDemo={!live} />
      {contacts
        ? <PartnerContacts contacts={contacts} today={toIstInput(nowMs()).slice(0, 10)} isDemo={!live} />
        : <p role="alert" className="rounded-2xl border border-red-200 bg-red-50 p-5 text-sm text-red-800">The contacts could not be loaded. Please reload the page.</p>}
    </>
  );
}
