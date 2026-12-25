import Link from "next/link";
import { IdCard } from "lucide-react";
import { MemberFrame } from "@/components/member/member-frame";
import { memberServices } from "@/lib/services/member/services";

export const instant = false;

/**
 * Event passes belong to everyone who registered, with or without a membership. Nothing stands between a person and the
 * entry pass here: no claim form and no request to confirm a mobile number.
 */
export default async function PassesLayout({ children }: { children: React.ReactNode }) {
  const profile = await memberServices.getProfile();
  // Passes are shown even if the profile cannot be read. The hint about a membership then stays away.
  const status = profile.ok ? profile.data.membership.status : profile.error.code === "unknown" ? null : "not_started";
  const withoutMembership = status === "not_started" || status === "profile_incomplete";
  return (
    <MemberFrame>
      {children}
      {withoutMembership ? (
        <aside className="mt-6 flex flex-col gap-3 rounded-2xl bg-brand-white p-5 ring-1 ring-brand-border sm:flex-row sm:items-center sm:justify-between">
          <div className="flex min-w-0 items-start gap-3">
            <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-brand-cloud text-brand-accent"><IdCard className="size-5" aria-hidden /></span>
            <div className="min-w-0">
              <p className="text-sm font-semibold text-brand-ink">Your event pass works without a membership</p>
              <p className="mt-0.5 text-sm text-brand-secondary">You can also claim your free CSC Membership ID. Your passes stay here.</p>
            </div>
          </div>
          <Link href="/profile/claim" className="inline-flex h-10 shrink-0 items-center justify-center rounded-lg bg-brand-ink px-4 text-sm font-semibold text-brand-white hover:bg-brand-ink/90 focus-visible:ring-3 focus-visible:ring-ring/50">Claim Free Membership</Link>
        </aside>
      ) : null}
    </MemberFrame>
  );
}
