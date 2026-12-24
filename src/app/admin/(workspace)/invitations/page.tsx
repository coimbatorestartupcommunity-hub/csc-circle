import type { Metadata } from "next";
import { AdminPageHeader } from "@/components/admin/admin-page-header";
import { AdminInvitationManager } from "@/components/admin/admin-invitation-manager";
import { requireAdminPagePermission } from "@/lib/admin/gate";

export const metadata: Metadata = { title: "Administrator Invitations" };
export default async function AdminInvitationsPage() {
  const context = await requireAdminPagePermission("roles.manage");
  return <><AdminPageHeader title="Administrator Invitations" description="Invite team members by email and choose their role. They get access after accepting the invitation." isDemo={context.mode === "preview"} /><AdminInvitationManager isDemo={context.mode !== "live"} /></>;
}
