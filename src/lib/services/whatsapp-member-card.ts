import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { findMemberByWhatsApp } from "@/lib/services/whatsapp-booking";
import { autoApproveDueMembershipClaims } from "@/lib/services/member/auto-approve";
import { isWhatsAppUserId } from "@/lib/whatsapp/meta-webhook";
import { SITE_URL } from "@/lib/services/whatsapp-links";

/** The answer to "Get my membership card": the live status of the membership linked to this WhatsApp number. */
export type MemberCard =
  | { state: "active"; fullName: string; memberNumber: string }
  | { state: "pending"; fullName: string }
  | { state: "inactive"; fullName: string }
  | { state: "none" }
  | { state: "hidden" }
  | { state: "unknown" };

export async function findMemberCard(phone: string): Promise<MemberCard> {
  if (isWhatsAppUserId(phone)) return { state: "hidden" };
  try {
    const admin = createAdminClient();
    const member = await findMemberByWhatsApp(admin, phone);
    if (!member) return { state: "none" };
    const read = async () => {
      const { data, error } = await admin.from("memberships").select("status, member_number").eq("user_id", member.userId).maybeSingle();
      if (error) throw new Error(error.message);
      return data;
    };
    let row = await read();
    if (row && ["claim_submitted", "pending_verification"].includes(String(row.status))) {
      // Applications older than five minutes are approved now, so nobody waits for the website to do it.
      await autoApproveDueMembershipClaims();
      row = await read();
    }
    const status = String(row?.status ?? "not_started");
    if (status === "active" && row?.member_number) return { state: "active", fullName: member.fullName, memberNumber: row.member_number };
    if (["claim_submitted", "pending_verification"].includes(status)) return { state: "pending", fullName: member.fullName };
    if (["suspended", "revoked", "expired", "rejected"].includes(status)) return { state: "inactive", fullName: member.fullName };
    return { state: "none" };
  } catch {
    return { state: "unknown" };
  }
}

export function formatMemberCardReply(card: MemberCard, tanglish: boolean): string {
  const cardUrl = `${SITE_URL}/profile/id-card`;
  const joinUrl = `${SITE_URL}/membership`;
  const t = (en: string, ta: string) => (tanglish ? ta : en);
  switch (card.state) {
    case "active":
      return [
        t("🪪 *Your CSC Membership Card*", "🪪 *Unga CSC Membership Card*"),
        "",
        `*Name:* ${card.fullName}`,
        `*Member ID:* ${card.memberNumber}`,
        "*Status:* Active ✅",
        "",
        t("Sign in to view your card or download it as a *PDF* or an *image*:", "Login panni, unga card-a paarunga illa *PDF* / *image*-a download pannunga:"),
        cardUrl,
      ].join("\n");
    case "pending":
      return [
        t("⏳ *Your membership is being reviewed*", "⏳ *Unga membership review-la irukku*"),
        "",
        `*Name:* ${card.fullName}`,
        "",
        t("Approval usually takes about *5 minutes*. Send */card* again after that.", "Approval-ku normal-a *5 nimisham* aagum. Adhukku apram */card* nu thirumba anuppunga."),
      ].join("\n");
    case "inactive":
      return [
        t("🪪 *Your membership is not active at the moment*", "🪪 *Unga membership ippo active-a illa*"),
        "",
        t("Please send */support* and our organising team will help you.", "*/support* nu anuppunga, namma organising team help pannuvanga."),
      ].join("\n");
    case "hidden":
      return [
        "🪪 *CSC Membership Card*",
        "",
        t("WhatsApp hides your phone number, so we cannot look up your membership here.", "WhatsApp unga phone number-a maraikkudhu, athanala inga unga membership-a paaka mudiyala."),
        "",
        t("Sign in to view or download your card:", "Login panni unga card-a paarunga:"),
        cardUrl,
      ].join("\n");
    case "none":
      return [
        t("🪪 *No membership found for this WhatsApp number*", "🪪 *Indha WhatsApp number-ku membership edhuvum illa*"),
        "",
        `• ${t("*Already a member?* Sign in to see your card:", "*Already member-a?* Login panni card-a paarunga:")}\n${cardUrl}`,
        `• ${t("*New here?* Membership is *free*. Join here:", "*Pudhusa?* Membership *free*. Inga join pannunga:")}\n${joinUrl}`,
      ].join("\n");
    default:
      return [
        t("🪪 *Your CSC Membership Card*", "🪪 *Unga CSC Membership Card*"),
        "",
        t("Sign in to view your card or download it as a *PDF* or an *image*:", "Login panni, unga card-a paarunga illa *PDF* / *image*-a download pannunga:"),
        cardUrl,
      ].join("\n");
  }
}
