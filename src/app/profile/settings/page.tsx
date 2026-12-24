import Link from "next/link";
import { MemberPageHeader } from "@/components/member/member-page-header";
import { MemberSettingsForm } from "@/components/member/member-settings-form";
import { SignInDetailsCard } from "@/components/member/sign-in-details-card";
import { EmptyState } from "@/components/common/empty-state";
import { LogOut, Settings, User } from "lucide-react";
import { Button } from "@/components/ui/button";
import { getMemberContext } from "@/lib/services/member/context";
import { memberServices } from "@/lib/services/member/services";
import { hasConfirmedPhone } from "@/lib/phone/confirmed";

export const metadata = { title: "Settings" };

export default async function MemberSettingsPage() {
  const ctx = await getMemberContext();
  const res = await memberServices.getProfile();

  if (!res.ok) {
    return (
      <>
        <MemberPageHeader title="Settings" />
        <EmptyState icon={Settings} title="Settings unavailable." description={res.error.message} />
      </>
    );
  }

  const profile = res.data;
  // Accounts opened with a mobile number carry a placeholder until an email address is added.
  const email = profile.email && !profile.email.endsWith("@login.csc.internal") ? profile.email : null;

  return (
    <>
      <MemberPageHeader
        title="Settings"
        description="Change your mobile number, email ID and password, and choose what is shared."
      />

      <div className="flex w-full min-w-0 flex-col gap-6">
        <SignInDetailsCard phone={profile.whatsapp || null} phoneConfirmed={hasConfirmedPhone(profile)} email={email} />

        <MemberSettingsForm key={profile.id} profile={profile} isDemo={ctx.mode === "preview"} />

        <div className="flex flex-wrap items-center justify-between gap-3">
          <Button variant="outline" render={<Link href="/profile/account" />} className="gap-2">
            <User className="size-4" /> Edit Account Profile
          </Button>
          <form action="/auth/signout" method="post">
            <Button type="submit" variant="outline" className="gap-2 border-rose-200 text-rose-700 hover:bg-rose-50">
              <LogOut className="size-4" /> Sign Out
            </Button>
          </form>
        </div>
      </div>
    </>
  );
}
