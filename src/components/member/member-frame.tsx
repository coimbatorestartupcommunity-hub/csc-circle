import type * as React from "react";
import { DemoBanner } from "@/components/member/demo-banner";
import { MemberShell } from "@/components/member/member-shell";
import { membershipStatusMeta } from "@/lib/content/member-taxonomy";
import { getMemberContext } from "@/lib/services/member/context";
import { memberServices } from "@/lib/services/member/services";
import { createClient } from "@/lib/supabase/server";

/** The frame of the signed-in area: the menu, the person's name and the membership status. */
export async function MemberFrame({ children }: { children: React.ReactNode }) {
  const ctx = await getMemberContext();
  const [profileRes, ownAdminRole] = await Promise.all([
    memberServices.getProfile(),
    ctx.mode === "live"
      ? createClient().then((supabase) => supabase.from("admin_roles").select("role").eq("user_id", ctx.user!.id).limit(1).maybeSingle())
      : Promise.resolve(null),
  ]);
  const profile = profileRes.ok ? profileRes.data : null;
  // Only a convenience link: people can read their own role, and every admin page checks the access again.
  const isAdmin = Boolean(ownAdminRole && !ownAdminRole.error && ownAdminRole.data);
  const meta = membershipStatusMeta[profile?.membership.status ?? "not_started"];
  const memberNumber = profile?.membership.memberNumber;

  return (
    <>
      {ctx.mode === "preview" ? <DemoBanner /> : null}
      <MemberShell
        memberName={profile?.displayName || profile?.fullName || "Member"}
        avatarUrl={profile?.portraitUrl ?? profile?.avatarUrl}
        statusLabel={meta.label}
        statusTone={meta.tone}
        accountHref={isAdmin ? "/admin" : "/profile"}
        accountLabel={isAdmin ? "Admin Dashboard" : memberNumber ? `Member #${memberNumber}` : "Profile"}
      >
        {children}
      </MemberShell>
    </>
  );
}
