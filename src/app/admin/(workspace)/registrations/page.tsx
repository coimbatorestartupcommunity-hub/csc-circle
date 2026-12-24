import { AdminPageHeader } from "@/components/admin/admin-page-header";
import { DataTable, type Column, type Facet, type ActionDef } from "@/components/admin/data-table";
import { requireAdminPagePermission, can } from "@/lib/admin/gate";
import { adminServices } from "@/lib/admin/services";

export const metadata = { title: "Registrations" };

const columns: Column[] = [
  { key: "reference", header: "UID", type: "mono", sortable: true },
  { key: "eventTitle", header: "Event" },
  { key: "memberName", header: "Name" },
  { key: "location", header: "Location" },
  { key: "createdAt", header: "Submitted", type: "date", sortable: true },
  { key: "payment", header: "Payment", type: "badge" },
  { key: "status", header: "Status", type: "statusRegistration", sortable: true },
  { key: "attendance", header: "Attendance", type: "badge" },
];

const facets: Facet[] = [
  {
    key: "status",
    label: "Status",
    options: [
      { label: "Pending review", value: "pending_review" },
      { label: "Confirmed", value: "confirmed" },
      { label: "Waitlisted", value: "waitlisted" },
      { label: "Cancelled", value: "cancelled" },
      { label: "Checked in", value: "checked_in" },
    ],
  },
];

export default async function AdminRegistrationsPage() {
  const ctx = await requireAdminPagePermission("registrations.read");
  const res = await adminServices.listRegistrations();
  const rows = res.ok ? res.data : [];

  const actions: ActionDef[] | undefined = can(ctx, "registrations.approve")
    ? [
        { operation: ctx.mode === "live" ? { kind: "registration", decision: "confirmed" } : undefined, label: "Approve", message: "The seat is confirmed if the event still has room, and the entry pass is sent by email.", visibleForStatuses: ["pending", "pending_review", "waitlisted"] },
        { operation: ctx.mode === "live" ? { kind: "registration", decision: "waitlisted" } : undefined, label: "Waitlist", visibleForStatuses: ["pending", "pending_review"] },
        { operation: ctx.mode === "live" ? { kind: "registration", decision: "cancelled" } : undefined, label: "Cancel", variant: "destructive", confirm: "Cancel this registration?", visibleForStatuses: ["pending", "pending_review", "pending_payment", "payment_verification", "confirmed", "waitlisted"] },
      ]
    : undefined;

  return (
    <>
      <AdminPageHeader
        title="Registrations"
        description="Everyone who registered for an event, with their entry pass and attendance."
        isDemo={ctx.mode === "preview"}
      />
      <DataTable
        rows={rows}
        columns={columns}
        facets={facets}
        searchKeys={["reference", "eventTitle", "memberName"]}
        rowHrefBase="/admin/registrations"
        actions={actions}
        emptyMessage={res.ok ? "No registrations." : res.error.message}
      />
    </>
  );
}
