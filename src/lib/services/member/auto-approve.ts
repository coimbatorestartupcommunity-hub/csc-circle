import { after } from "next/server";
import { randomBytes } from "node:crypto";
import { scheduleNotificationDelivery } from "@/lib/notifications/schedule";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Database } from "@/lib/supabase/database.types";

type Status = Database["public"]["Enums"]["membership_status"];

/**
 * An application is approved this long after it was sent. The website promises "about 5 minutes", and Vercel ends
 * every request after 300 seconds, so the approval has to happen a little earlier than that.
 */
export const APPROVAL_DELAY_MS = 270_000;

/**
 * Approves every application that has waited long enough and sends the "membership approved" messages.
 * Returns how many memberships were activated.
 */
export async function autoApproveDueMembershipClaims(): Promise<number> {
  try {
    const admin = createAdminClient();
    const { data: claims, error: claimsError } = await admin
      .from("membership_claims")
      .select("id, user_id, submitted_at, status")
      .in("status", ["claim_submitted", "pending_verification"])
      .lte("submitted_at", new Date(Date.now() - APPROVAL_DELAY_MS).toISOString());
    if (claimsError || !claims || claims.length === 0) return 0;

    let approvedCount = 0;
    for (const claim of claims) {
      const { data: member, error: memberError } = await admin
        .from("memberships")
        .select("id, member_number, status")
        .eq("user_id", claim.user_id)
        .maybeSingle();
      if (memberError || !member) continue;
      // Suspended and revoked accounts stay as they are.
      if (["suspended", "revoked"].includes(member.status)) continue;

      let memberNumber = member.member_number;
      if (!memberNumber) {
        const { data: next, error: numberError } = await admin.rpc("next_member_number");
        if (numberError || !next) {
          console.error("[auto-approve] No member number was available:", numberError?.message ?? "empty answer");
          continue;
        }
        memberNumber = next;
      }

      const { error: claimError } = await admin.from("membership_claims").update({ status: "active" as Status }).eq("id", claim.id);
      if (claimError) continue;
      // Setting the membership to active also queues the email and the WhatsApp message.
      const { error: saveError } = await admin
        .from("memberships")
        .update({
          status: "active" as Status,
          member_number: memberNumber,
          issued_at: new Date().toISOString(),
          verification_token: randomBytes(32).toString("hex"),
        })
        .eq("user_id", claim.user_id)
        // Another run may have approved it in the same second. The number and the QR code that were sent out stay.
        .neq("status", "active");
      if (saveError) {
        // For example, two approvals took the same member number. Put the claim back so the next run tries again.
        await admin.from("membership_claims").update({ status: claim.status }).eq("id", claim.id);
        console.error("[auto-approve] A membership could not be activated:", saveError.message);
        continue;
      }
      approvedCount++;
    }

    if (approvedCount > 0) scheduleNotificationDelivery();
    return approvedCount;
  } catch (err) {
    console.error("[auto-approve] Approving applications failed:", err);
    return 0;
  }
}

/**
 * Call this when an application is sent. The request stays open in the background until the application is due and then
 * approves it, so nobody has to open the website again first. If the server stops earlier, the next visit or the daily
 * job approves it instead.
 */
export function scheduleAutoApproval(): void {
  after(async () => {
    await new Promise((resolve) => setTimeout(resolve, APPROVAL_DELAY_MS + 2_000));
    await autoApproveDueMembershipClaims();
  });
}
