import type { NotificationStatus } from "@/types/admin";

export const notificationStatusMeta: Record<NotificationStatus, { label: string; tone: string }> = {
  processing: { label: "Processing", tone: "bg-brand-blue text-brand-ink" },
  failed_retryable: { label: "Retry scheduled", tone: "bg-brand-gold text-brand-ink" },
  failed_permanent: { label: "Needs review", tone: "bg-brand-red text-brand-ink" },
  queued: { label: "Queued", tone: "bg-brand-blue text-brand-ink" },
  sent: { label: "SMTP accepted", tone: "bg-green-100 text-green-700" },
  available: { label: "Available in inbox", tone: "bg-green-100 text-green-700" },
  superseded: { label: "Superseded", tone: "bg-brand-cloud text-brand-muted" },
  failed: { label: "Failed", tone: "bg-brand-red text-brand-ink" },
  retrying: { label: "Retrying", tone: "bg-brand-gold text-brand-ink" },
};

export function notificationIssueLabel(
  status: NotificationStatus,
  code?: string,
  channel?: "in_app" | "email" | "whatsapp",
  type?: string,
): string | undefined {
  if (!code) return undefined;
  if (status === "superseded" && code === "SUPERSEDED_BUSINESS_STATE") {
    const membershipNotice = type === "claim.pending_verification" || type?.startsWith("Membership") === true;
    if (!membershipNotice) {
      return channel === "email"
        ? "The source record changed before dispatch; this email was not sent."
        : "The source record changed; this notice was replaced by a newer update.";
    }
    return channel === "email"
      ? "Claim status advanced before dispatch; this email was not sent."
      : "Claim status advanced; this older inbox notice was replaced by the current status.";
  }
  return code;
}

export const publicationStatusMeta: Record<string, { label: string; tone: string }> = {
  draft: { label: "Draft", tone: "bg-brand-cloud text-brand-muted" },
  pending: { label: "Pending", tone: "bg-brand-gold text-brand-ink" },
  published: { label: "Published", tone: "bg-green-100 text-green-700" },
  archived: { label: "Archived", tone: "bg-brand-cloud text-brand-muted" },
  scheduled: { label: "Scheduled", tone: "bg-brand-blue text-brand-ink" },
  expired: { label: "Expired", tone: "bg-brand-cloud text-brand-muted" },
  unpublished: { label: "Unpublished", tone: "bg-brand-gold text-brand-ink" },
  deleted: { label: "Deleted", tone: "bg-brand-red text-brand-ink" },
  cancelled: { label: "Cancelled", tone: "bg-brand-red text-brand-ink" },
};
