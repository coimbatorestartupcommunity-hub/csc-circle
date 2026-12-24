import Link from "next/link";
import type { SupabaseClient } from "@supabase/supabase-js";
import { ArrowLeft } from "lucide-react";
import { AdminPageHeader } from "@/components/admin/admin-page-header";
import { DownloadButton } from "@/components/admin/reserved";
import { DataTable } from "@/components/admin/data-table";
import { requireAdminPagePermission, can } from "@/lib/admin/gate";
import { createAdminClient } from "@/lib/supabase/admin";
import { GoogleFormImport } from "@/components/admin/google-form-import";
import { ResendAllPassesButton } from "@/components/admin/resend-all-passes-button";
import { EventWaitlistManager, type WaitlistRow } from "@/components/admin/event-waitlist-manager";

export const metadata = { title: "Event registrations" };

export default async function EventRegistrationsPage({ params }: { params: Promise<{ eventId: string }> }) {
  const { eventId } = await params;
  const ctx = await requireAdminPagePermission("registrations.read");
  const client = createAdminClient();
  const [{ data: event }, { data: records, error }, { data: imported }, { data: freePasses }, { data: orders }] = await Promise.all([
    client.from("events").select("id,title").eq("id", eventId).maybeSingle(),
    client.from("paid_event_registrations").select("id,full_name,email,whatsapp,attendee_count,total_amount_paid,upi_transaction_ref,payment_screenshot_path,reference,status,created_at").eq("event_id", eventId).order("created_at", { ascending: false }),
    client.from("event_registrations").select("id,reference,attendee_name,source_email,status,created_at").eq("event_id", eventId).eq("source", "google_form_import").order("created_at", { ascending: false }),
    client.from("event_registrations").select("id,reference,attendee_name,source_email,status,created_at").eq("event_id", eventId).eq("source", "platform").eq("payment", "not_required").is("paid_registration_id", null).order("created_at", { ascending: false }),
    client.from("event_payment_orders").select("order_reference,paid_registration_id").eq("event_id", eventId).in("status", ["verified", "reconciled"]),
  ]);
  const { data: importMetadata } = imported?.length ? await client.from("event_registration_import_metadata").select("registration_id,metadata").in("registration_id", imported.map((row) => row.id)) : { data: [] };
  if (!event) return <p className="text-brand-muted">Event not found.</p>;
  // Waitlist: anyone whose email now has a confirmed paid registration or pass is shown as paid.
  const { data: waitlistData } = await (client as unknown as SupabaseClient)
    .from("event_waitlist")
    .select("id,full_name,email,whatsapp,organization,notes,status,created_at,invited_at,invite_expires_at")
    .eq("event_id", eventId)
    .neq("status", "cancelled")
    .order("created_at", { ascending: true });
  const waitlist = (waitlistData ?? []) as { id: string; full_name: string; email: string; whatsapp: string; organization: string | null; notes: string | null; status: string; created_at: string; invited_at: string | null; invite_expires_at: string | null }[];
  const paidEmails = new Set([
    ...(records ?? []).filter((r) => r.status === "confirmed").map((r) => String(r.email).toLowerCase()),
    ...(freePasses ?? []).concat(imported ?? []).filter((r) => r.status === "confirmed" || r.status === "checked_in").map((r) => String(r.source_email ?? "").toLowerCase()),
  ]);
  const { data: platformPasses } = waitlist.length
    ? await client.from("event_registrations").select("source_email").eq("event_id", eventId).in("status", ["confirmed", "checked_in"]).in("source_email", waitlist.map((w) => String(w.email).toLowerCase()))
    : { data: [] };
  for (const pass of platformPasses ?? []) paidEmails.add(String(pass.source_email ?? "").toLowerCase());
  const nowMs = new Date().getTime();
  const waitlistRows: WaitlistRow[] = waitlist.map((w) => ({
    id: w.id,
    fullName: w.full_name,
    email: w.email,
    whatsapp: w.whatsapp,
    organization: w.organization,
    notes: w.notes,
    status: paidEmails.has(String(w.email).toLowerCase())
      ? "paid"
      : w.status === "invited" && w.invite_expires_at && Date.parse(w.invite_expires_at) <= nowMs
        ? "expired"
        : (w.status as "waiting" | "invited"),
    joinedAt: w.created_at,
    invitedAt: w.invited_at,
    inviteExpiresAt: w.invite_expires_at,
  }));
  const orderOf = new Map((orders ?? []).map((order) => [order.paid_registration_id, order.order_reference]));
  const rows = (records ?? []).map((row) => {
    const amount = Number(row.total_amount_paid);
    const order = orderOf.get(row.id);
    return {
      id: row.id, name: row.full_name, contact: `${row.email} · ${row.whatsapp}`,
      attendees: row.attendee_count, amount: amount > 0 ? `₹${amount.toLocaleString("en-IN")}` : "Free",
      txnRef: amount > 0 ? order ?? row.upi_transaction_ref : row.reference, status: row.status,
      // People who paid before the online checkout existed uploaded a picture of their payment.
      proof: row.payment_screenshot_path ? { href: `/api/admin/events/registrations/proof?registration=${row.id}`, label: "View proof" } : amount > 0 ? "Paid online" : "Free admission",
      createdAt: row.created_at,
    };
  });
  const freeRows = (freePasses ?? []).map((row) => ({
    id: row.id,
    name: row.attendee_name ?? "Attendee",
    contact: row.source_email ?? "Email unavailable",
    attendees: 1,
    amount: "Free",
    txnRef: row.reference,
    status: row.status,
    proof: "Free admission",
    createdAt: row.created_at,
  }));
  const metadataById = new Map((importMetadata ?? []).map((item) => [item.registration_id, item.metadata as Record<string, unknown>]));
  const importedRows = (imported ?? []).map((row) => {
    const info = metadataById.get(row.id) ?? {};
    const driveUrl = typeof info.paymentScreenshotDriveUrl === "string" && info.paymentScreenshotDriveUrl.startsWith("https://") ? info.paymentScreenshotDriveUrl : "";
    return { id: row.id, name: row.attendee_name ?? "Name unavailable", contact: row.source_email ?? "Email unavailable", attendees: Number(info.attendeeCount ?? 1), amount: typeof info.amountPaid === "number" ? `₹${info.amountPaid.toLocaleString("en-IN")}` : "—", txnRef: typeof info.transactionRef === "string" ? info.transactionRef : "—", proof: driveUrl ? { href: driveUrl, label: "Google Drive proof" } : "Not provided", status: row.status, createdAt: row.created_at };
  });
  const confirmedCount =
    (imported ?? []).filter((r) => r.status === "confirmed").length +
    (records ?? []).filter((r) => r.status === "confirmed").length +
    (freePasses ?? []).filter((r) => r.status === "confirmed").length;

  return (
    <div className="flex flex-col gap-5">
      <Link
        href={`/admin/events/${eventId}`}
        className="inline-flex min-h-9 w-fit items-center gap-2 text-sm text-brand-muted hover:text-brand-ink"
      >
        <ArrowLeft className="size-4" />
        Back to event
      </Link>
      <AdminPageHeader
        title="Registrations"
        description={event.title}
        isDemo={ctx.mode === "preview"}
        action={
          <div className="flex flex-wrap items-center gap-2">
            {can(ctx, "registrations.approve") ? (
              <ResendAllPassesButton
                eventId={eventId}
                confirmedCount={confirmedCount}
              />
            ) : null}
            {can(ctx, "payments.verify") ? (
              <Link
                href={`/admin/events/${eventId}/finance`}
                className="inline-flex h-9 shrink-0 items-center justify-center gap-2 rounded-xl border border-brand-border bg-white px-3.5 text-xs font-semibold text-brand-ink shadow-2xs transition hover:bg-brand-cloud"
              >
                Finance &amp; report
              </Link>
            ) : null}
            <DownloadButton href={`/api/admin/events/registrations/export?event=${eventId}`} what="Downloading the registrations" className="h-9 shrink-0 gap-2 rounded-xl px-3.5 text-xs font-semibold">Download CSV</DownloadButton>
          </div>
        }
      />
    {waitlistRows.length > 0 ? <EventWaitlistManager eventId={eventId} rows={waitlistRows} canManage={ctx.mode === "live" && can(ctx, "registrations.approve")} /> : null}
    {can(ctx, "registrations.approve") ? <GoogleFormImport eventId={eventId} /> : null}
    {importedRows.length > 0 ? <section className="grid gap-3"><h2 className="text-lg font-semibold text-brand-ink">Google Form imports</h2><DataTable rows={importedRows} columns={[{ key: "name", header: "Name", sortable: true }, { key: "contact", header: "Contact" }, { key: "attendees", header: "Attendees" }, { key: "amount", header: "Amount paid" }, { key: "txnRef", header: "UPI transaction reference" }, { key: "proof", header: "Payment screenshot", type: "link" }, { key: "status", header: "Status", type: "badge" }, { key: "createdAt", header: "Form submitted", type: "date" }]} searchKeys={["name", "contact", "txnRef"]} actions={can(ctx, "registrations.approve") ? [{ operation: ctx.mode === "live" ? { kind: "imported_registration", decision: "confirmed" } : undefined, label: "Approve and issue pass", message: "Confirm the recorded payment. The entry pass is created and sent by email.", visibleForStatuses: ["pending_review"] }, { operation: ctx.mode === "live" ? { kind: "resend_event_pass", decision: "resend" } : undefined, label: "Resend pass", message: "Send the event pass by email again.", visibleForStatuses: ["confirmed"] }, { operation: ctx.mode === "live" ? { kind: "delete_registration", decision: "delete" } : undefined, label: "Delete", reserved: "Deleting a registration", variant: "destructive", message: "Are you sure you want to permanently delete this registration record and revoke the pass?", confirm: "Delete Registration" }] : undefined} /></section> : null}
    <DataTable rows={[...rows, ...freeRows]} columns={[{ key: "name", header: "Name", sortable: true }, { key: "contact", header: "Contact" }, { key: "attendees", header: "Attendees", sortable: true }, { key: "amount", header: "Amount" }, { key: "txnRef", header: "Reference" }, { key: "proof", header: "Payment", type: "link" }, { key: "status", header: "Status", type: "badge" }, { key: "createdAt", header: "Submitted", type: "date" }]} searchKeys={["name", "contact", "txnRef"]} emptyMessage={error ? "Registrations could not be loaded." : "No registrations yet."} actions={can(ctx, "registrations.approve") ? [{ operation: ctx.mode === "live" ? { kind: "resend_event_pass", decision: "resend" } : undefined, label: "Resend pass", message: "Send the event pass by email again.", visibleForStatuses: ["confirmed"] }, { operation: ctx.mode === "live" ? { kind: "delete_registration", decision: "delete" } : undefined, label: "Delete", reserved: "Deleting a registration", variant: "destructive", message: "Are you sure you want to permanently delete this registration record and revoke the pass?", confirm: "Delete Registration" }] : undefined} />
    </div>
  );
}
