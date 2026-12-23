import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { AdminPageHeader } from "@/components/admin/admin-page-header";
import { EventEditorForm } from "@/components/admin/event-editor-form";
import { AdminUnavailable } from "@/components/admin/admin-unavailable";
import { requireAdminPagePermission, can } from "@/lib/admin/gate";
import { loadOrganizerChoices } from "@/lib/finance/event-organizers";

export const metadata = { title: "New event" };

export default async function NewEventPage() {
  const ctx = await requireAdminPagePermission("events.create");
  if (!can(ctx, "events.create")) return <AdminUnavailable forbidden />;

  const organizers = ctx.mode === "live" ? await loadOrganizerChoices(null).catch((err) => { console.error("[admin/events]", err); return null; }) : { organizations: [], selected: [], locked: false };
  if (!organizers) return <AdminUnavailable />;

  return (
    <>
      <Link href="/admin/events" className="mb-3 inline-flex items-center gap-1.5 text-sm text-brand-muted hover:text-brand-ink">
        <ArrowLeft className="size-4" /> Back to events
      </Link>
      <AdminPageHeader title="Create event" description="Fill in the event details and preview before publishing." isDemo={ctx.mode === "preview"} />
      <EventEditorForm
        mode="create"
        isDemo={ctx.mode === "preview"}
        canPublishSurfaces={can(ctx, "events.publish") && can(ctx, "content.manage")}
        organizations={organizers.organizations}
        canManageOrganizations={can(ctx, "content.manage")}
        initial={{ organizerIds: organizers.selected }}
      />
    </>
  );
}
