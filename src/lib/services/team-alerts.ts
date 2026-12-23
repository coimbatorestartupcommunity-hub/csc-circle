import "server-only";
import { enqueueWhatsAppNotification } from "@/lib/notifications/whatsapp-outbox";
import { triggerViaSocketFlow } from "@/lib/services/viasocket";
import { CSC_WHATSAPP_FOOTER } from "@/lib/notifications/whatsapp-outbox";

/**
 * Administrator alerts. Sent to the administrators' phones on WhatsApp and to the viaSocket flow (when connected),
 * which can post them to the leadership group:
 * - Member ID Card Claims
 * - Event RSVPs & Ticket Registrations
 * - Payment UTR Claims & Reconciliation
 * - New Collaboration Proposals
 * - High-Priority Support Escalations
 */

export const TEAM_WHATSAPP_GROUP_URL =
  process.env.CSC_TEAM_WHATSAPP_GROUP_URL ||
  "https://chat.whatsapp.com/H3Nbi9oKWBcEmPQop0B5X3?s=cl&p=i&iam=2";

export const TEAM_WHATSAPP_GROUP_CHAT_ID =
  process.env.CSC_TEAM_WHATSAPP_GROUP_CHAT_ID || "H3Nbi9oKWBcEmPQop0B5X3@g.us";

/** Administrators who receive alerts on WhatsApp (Vikash Saravanan, CTO). */
const ADMIN_ALERT_PHONES = ["919342877474"];

export type TeamAlertType =
  | "member_id_claimed"
  | "event_rsvp"
  | "payment_utr_claimed"
  | "collaboration_proposed"
  | "opportunity_submitted"
  | "contact_inquiry"
  | "resource_proposed"
  | "event_proposed"
  | "mobile_verified"
  | "support_escalated"
  | "system_maintenance"
  | "test_broadcast"
  | "feedback_submitted"
  | "idea_submitted";

export interface TeamAlertParams {
  type: TeamAlertType;
  title: string;
  fields: Record<string, string | number | undefined | null>;
  actionUrl?: string;
}

export function formatTeamAlertMessage(params: TeamAlertParams): string {
  const lines: string[] = [];
  lines.push(`🚨 *CSC LEADERSHIP ALERT: ${params.title.toUpperCase()}*`);
  lines.push("");

  for (const [key, val] of Object.entries(params.fields)) {
    if (val !== undefined && val !== null && val !== "") {
      lines.push(`✦ *${key}:* ${val}`);
    }
  }

  if (params.actionUrl) {
    lines.push("");
    lines.push(`🔗 *Review in Admin:* ${params.actionUrl}`);
  }

  lines.push("");
  lines.push(CSC_WHATSAPP_FOOTER);

  return lines.join("\n");
}

/**
 * Sends an alert to the administrators.
 * Non-blocking: will never crash caller or user requests.
 */
export async function dispatchTeamWhatsAppAlert(params: TeamAlertParams): Promise<{
  success: boolean;
  messageId?: string;
  error?: string;
}> {
  const formattedText = formatTeamAlertMessage(params);

  try {
    const { getSubsystemMaintenanceConfig } = await import("@/lib/services/system-settings");
    const subsystems = await getSubsystemMaintenanceConfig();
    if (subsystems.messagingAutomations?.paused) {
      console.log(`[team-alerts] Dispatch skipped: messagingAutomations subsystem is paused (${subsystems.messagingAutomations.reason || "Kill-switch active"})`);
      return { success: false, error: "Messaging automations paused by admin kill-switch" };
    }

    // 1. Dispatch to viaSocket Flow automation pipeline
    void triggerViaSocketFlow("team_group_alert", {
      alertType: params.type,
      title: params.title,
      fields: params.fields,
      actionUrl: params.actionUrl,
      groupUrl: TEAM_WHATSAPP_GROUP_URL,
      groupChatId: TEAM_WHATSAPP_GROUP_CHAT_ID,
      formattedText,
      timestamp: new Date().toISOString(),
    }).catch((vsErr) => {
      console.warn("[team-alerts] viaSocket group alert dispatch warning:", vsErr);
    });

    // 2. WhatsApp message to the administrators' own phones. Meta's Cloud API cannot post into a group invite link.
    const stamp = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const summary = Object.entries(params.fields)
      .filter(([, value]) => value !== undefined && value !== null && value !== "")
      .map(([key, value]) => `${key}: ${value}`)
      .join(" | ");
    const results = await Promise.all(
      ADMIN_ALERT_PHONES.map((phone) =>
        enqueueWhatsAppNotification({
          recipientPhone: phone,
          text: formattedText,
          messageType: `team_alert_${params.type}`,
          idempotencyKey: `team-alert-${params.type}-${phone}-${stamp}`,
          templateName: "csc_admin_alert",
          templateVariables: [params.title, summary.slice(0, 700)],
        }),
      ),
    );
    return { success: true, messageId: results[0]?.outboxId };
  } catch (err) {
    const error = err instanceof Error ? err.message : "Unknown error";
    console.error("[team-alerts] Failed to dispatch team alert:", error);
    return { success: false, error };
  }
}
