import { MemberFrame } from "@/components/member/member-frame";
import { MembershipClaimInterceptor } from "@/components/member/membership-claim-interceptor";
import { PhoneVerificationModal } from "@/components/member/phone-verification-modal";
import { hasConfirmedPhone } from "@/lib/phone/confirmed";
import { getMemberContext } from "@/lib/services/member/context";
import { memberServices } from "@/lib/services/member/services";
import { dataOrNull } from "@/types/member";
import { areWhatsAppCodesAvailable } from "@/lib/whatsapp/pause";

export const instant = false;

/** The member area. Whoever has not claimed a membership yet gets the claim form first. */
export default async function MemberLayout({ children }: { children: React.ReactNode }) {
  const ctx = await getMemberContext();
  const [profileRes, whatsappReady] = await Promise.all([memberServices.getProfile(), areWhatsAppCodesAvailable()]);
  // A profile that could not be read is not the same as "no membership yet": nobody is asked to claim a membership twice.
  const profile = dataOrNull(profileRes);
  const status = profile?.membership.status ?? "not_started";
  if (ctx.mode === "live" && (status === "not_started" || status === "profile_incomplete")) {
    return <MembershipClaimInterceptor displayName={profile?.displayName || profile?.fullName} />;
  }
  return (
    <>
      {ctx.mode === "live" ? (
        <PhoneVerificationModal isVerified={hasConfirmedPhone(profile)} initialPhone={profile?.whatsapp || ""} whatsappReady={whatsappReady} />
      ) : null}
      <MemberFrame>{children}</MemberFrame>
    </>
  );
}
