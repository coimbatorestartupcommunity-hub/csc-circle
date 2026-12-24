import type { Metadata } from "next";
import { LinkEmailModal } from "@/components/auth/link-email-modal";
import { MemberUnavailable } from "@/components/member/member-unavailable";
import { isPhoneOnlyEmail } from "@/lib/auth/phone-auth";
import { getMemberContext } from "@/lib/services/member/context";

export const metadata: Metadata = {
  title: { default: "Profile", template: "%s · CSC Circle Profile" },
  robots: { index: false, follow: false },
};

export const instant = false;

/** Everything under /profile is only for signed-in people. Event passes need nothing more; the rest also needs a membership claim. */
export default async function ProfileLayout({ children }: { children: React.ReactNode }) {
  const ctx = await getMemberContext();
  // Production, signed out: never render personal content.
  if (ctx.mode === "closed") return <MemberUnavailable />;
  // Someone who signed in with a mobile number adds the email address first. It may lead to an account they already have.
  if (ctx.mode === "live" && isPhoneOnlyEmail(ctx.user?.email)) return <LinkEmailModal isOpen />;
  return children;
}
