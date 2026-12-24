import { AdminPageHeader } from "@/components/admin/admin-page-header";
import { ContactMessages } from "@/components/admin/consultations/contact-messages";
import { DataTable, type Column, type Facet } from "@/components/admin/data-table";
import { PageTabs } from "@/components/admin/page-tabs";
import { requireAdminPagePermission } from "@/lib/admin/gate";
import { adminServices } from "@/lib/admin/services";
import { countOpenContactMessages, loadContactMessages } from "@/lib/services/contact-messages";

export const metadata = { title: "Consultations" };

const columns: Column[] = [
  { key: "reference", header: "Reference", type: "mono" },
  { key: "fullName", header: "Name", sortable: true },
  { key: "startup", header: "Startup" },
  { key: "requested", header: "Requested" },
  { key: "submittedAt", header: "Submitted", type: "date", sortable: true },
  { key: "assignedTo", header: "Assigned" },
  { key: "status", header: "Status", type: "statusConsultation", sortable: true },
];

const facets: Facet[] = [
  {
    key: "status",
    label: "Status",
    options: [
      { label: "Submitted", value: "submitted" },
      { label: "Under review", value: "under_review" },
      { label: "More info required", value: "more_info_required" },
      { label: "Approved", value: "approved" },
      { label: "Scheduled", value: "scheduled" },
      { label: "Completed", value: "completed" },
      { label: "Declined", value: "declined" },
    ],
  },
];

/** Requests for a consultation, and the messages sent with the form on the contact page. */
export default async function AdminConsultationsPage({ searchParams }: { searchParams: Promise<{ view?: string }> }) {
  const { view } = await searchParams;
  const ctx = await requireAdminPagePermission("consultations.manage");
  const active = view === "messages" ? "messages" : "consultations";
  const open = ctx.mode === "live" ? await countOpenContactMessages() : 0;

  return (
    <>
      <AdminPageHeader
        title="Consultations"
        description={active === "messages"
          ? "Messages sent with the form on the contact page. Answer them, then mark them as answered."
          : "Requests from founders for a consultation. Open one to approve it, ask for details or set the meeting time."}
        isDemo={ctx.mode === "preview"}
      />
      <PageTabs
        label="Consultations and contact messages"
        active={active}
        tabs={[
          { id: "consultations", label: "Consultations", href: "/admin/consultations" },
          { id: "messages", label: open > 0 ? `Contact Messages (${open})` : "Contact Messages", href: "/admin/consultations?view=messages" },
        ]}
      />
      {active === "messages" ? <Messages live={ctx.mode === "live"} /> : <Consultations />}
    </>
  );
}

async function Consultations() {
  const res = await adminServices.listConsultations();
  return (
    <DataTable
      rows={res.ok ? res.data : []}
      columns={columns}
      facets={facets}
      searchKeys={["fullName", "reference", "startup", "requested"]}
      rowHrefBase="/admin/consultations"
      emptyMessage={res.ok ? "No consultation requests." : res.error.message}
    />
  );
}

async function Messages({ live }: { live: boolean }) {
  const messages = live
    ? await loadContactMessages().catch((error: unknown) => {
        console.error("[admin/consultations]", error instanceof Error ? error.message : "unknown error");
        return null;
      })
    : [];
  if (!messages) return <p role="alert" className="rounded-2xl border border-red-200 bg-red-50 p-5 text-sm text-red-800">The messages could not be loaded. Please reload the page.</p>;
  return <ContactMessages messages={messages} />;
}
