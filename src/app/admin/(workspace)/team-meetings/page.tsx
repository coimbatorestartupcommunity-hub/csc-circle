import type { Metadata } from "next";
import { connection } from "next/server";
import { AdminPageHeader } from "@/components/admin/admin-page-header";
import { TeamMeetings } from "@/components/admin/team-meetings";
import { can, requireAdminPagePermission } from "@/lib/admin/gate";
import { TEAM_MEETING_ACCESS } from "@/lib/admin/permissions";
import { getAuthUser } from "@/lib/supabase/server";
import { listMeetings } from "@/lib/team/meetings";
import { nowMs } from "@/lib/time";

export const metadata: Metadata = { title: "Team Meetings" };
// Every request shows the meetings as they are now.
export const instant = false;

/** The Super Admin plans the meetings here. Everybody else sees the meetings they are invited to. */
export default async function AdminTeamMeetingsPage() {
  // The page compares the meetings with the current time.
  await connection();
  const context = await requireAdminPagePermission(TEAM_MEETING_ACCESS);
  const live = context.mode === "live";
  const canManage = can(context, "meetings.manage");
  const viewer = canManage ? undefined : (await getAuthUser())?.email ?? "";
  const meetings = live
    ? await listMeetings(viewer).catch((error: unknown) => {
        console.error("[admin/team-meetings]", error instanceof Error ? error.message : "unknown error");
        return null;
      })
    : [];

  return (
    <>
      <AdminPageHeader
        title="Team Meetings"
        description={canManage
          ? "Plan the online meetings of the team, two every month, and invite everybody by email with one click."
          : "The online meetings of the team that you are invited to."}
        isDemo={!live}
      />
      {meetings
        ? <TeamMeetings meetings={meetings} canManage={canManage} now={nowMs()} isDemo={!live} />
        : <p role="alert" className="rounded-2xl border border-red-200 bg-red-50 p-5 text-sm text-red-800">The meetings could not be loaded. Please reload the page.</p>}
    </>
  );
}
