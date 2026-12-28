import type { Metadata } from "next";
import Link from "next/link";
import { UserPlus } from "lucide-react";
import { AdminPageHeader } from "@/components/admin/admin-page-header";
import { AdminRoleManager } from "@/components/admin/admin-role-manager";
import { TeamAccess } from "@/components/admin/team-access";
import { Button } from "@/components/ui/button";
import { loadActivity } from "@/lib/admin/activity";
import { listAdministrators } from "@/lib/admin/administrators";
import { requireAdminPagePermission } from "@/lib/admin/gate";
import { teamAccess } from "@/lib/team/access";
import { TEAM_ADDRESSES } from "@/lib/team/addresses";

export const metadata: Metadata = { title: "Roles & Permissions" };

export default async function AdminRolesPage() {
  const context = await requireAdminPagePermission("roles.manage");
  const [people, activity] = context.mode === "live"
    ? await Promise.all([
        listAdministrators().catch((error) => {
          console.error("[roles] administrators not loaded:", error instanceof Error ? error.message : "unknown error");
          return null;
        }),
        loadActivity({ group: "access", pageSize: 8 }).catch(() => null),
      ])
    : [[], null];
  const team = context.mode !== "live"
    ? TEAM_ADDRESSES.map((person) => ({ ...person, state: { kind: "ready" as const } }))
    // Without the list of administrators, nobody can say who already has access.
    : people && await teamAccess(people).catch((error) => {
        console.error("[roles] invitations not loaded:", error instanceof Error ? error.message : "unknown error");
        return null;
      });

  return (
    <>
      <AdminPageHeader
        title="Roles & Permissions"
        description="Who can open the admin area, and what each role may do."
        action={<Button render={<Link href="/admin/invitations" />} nativeButton={false}><UserPlus className="size-4" />Invite Someone Else</Button>}
        isDemo={context.mode === "preview"}
      />
      <AdminRoleManager people={people} history={activity?.entries ?? []}>
        <TeamAccess rows={team} isDemo={context.mode !== "live"} />
      </AdminRoleManager>
    </>
  );
}
