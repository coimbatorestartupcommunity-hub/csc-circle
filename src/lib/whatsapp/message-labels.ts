/** Plain names for the message types stored with every WhatsApp message. Used on the WhatsApp Agent page. */
const LABELS: Record<string, string> = {
  inbound_user_message: "Message received",
  inbound_ai_reply: "Assistant reply",
  support_prompt: "Support: asked for details",
  support_confirmation: "Support: request passed on",
  support_reply: "Support: answer from the team",
  phone_login_otp: "Sign-in code",
  phone_login_otp_widget: "Sign-in code",
  auth_security_code: "Security code",
  phone_verification_success: "Mobile number confirmed",
  claimed_phone_verify_reminder: "Reminder to confirm the number",
  stalled_claim_nudge: "Reminder about a waiting claim",
  FirstLoginWelcome: "Welcome message",
  MembershipApplicationReceived: "Membership application received",
  MembershipApproved: "Membership approved",
  membership_approved: "Membership approved",
  EventConfirmed: "Event ticket with QR code",
  EventRSVPReceived: "Event registration received",
  EventReminder: "Event reminder",
  EventReviewRequest: "Event rating request",
  EventPublishedBroadcast: "New event announcement",
  waitlist_payment_link: "Waitlist payment link",
  community_pulse_checkin: "Community check-in",
  agreement_invitation: "Agreement to sign",
  admin_live_verification: "Test message",
  test_verification: "Test message",
  system_notification: "Notification",
};

export function messageLabel(type: string | null | undefined): string {
  if (!type) return "Notification";
  if (LABELS[type]) return LABELS[type];
  if (type.startsWith("team_alert_")) return "Alert to the organisers";
  const words = type.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/_/g, " ").toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** WhatsApp shows long answers behind "Read more", and an approved template has room for about this much. */
export const SUPPORT_REPLY_LIMIT = 800;
