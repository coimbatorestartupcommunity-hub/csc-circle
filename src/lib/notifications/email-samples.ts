import "server-only";
import QRCode from "qrcode";
import { buildEventPassQrPayload, PASS_QR_STYLE } from "@/lib/member/qr";
import { formatEventRange } from "@/lib/format";
import { emailConfiguration } from "@/lib/notifications/config";
import { usesResend } from "@/lib/notifications/email";
import { renderNotification, type TemplateKey } from "@/lib/notifications/templates";
import {
  emailChangedMessage,
  emailConfirmationCodeMessage,
  passwordRecoveryMessage,
  securityCodeMessage,
  signupConfirmationMessage,
} from "@/lib/auth/security-code";
import { phoneVerifiedMessage } from "@/lib/services/phone-verification-notifications";
import { waitlistSeatMessage } from "@/lib/events/waitlist-email";
import { agreementCopyMessage, agreementInvitationMessage, agreementSignedAlertMessage, signedAgreementMessage } from "@/lib/agreements/notify";
import { buildAdminInvitationEmail } from "@/lib/admin/invitation-email";
import { renderTeamMeetingEmail, type TeamMeetingTemplate } from "@/lib/team/meeting-email";

/**
 * Every email the site sends, filled with made-up details, for the preview on the Email & PDF Studio page.
 * Each one is built by the same code that builds the real email, so the preview cannot differ from it.
 */
export interface EmailSample {
  id: string;
  group: string;
  label: string;
  /** When people get it. */
  when: string;
}

interface Message {
  subject: string;
  html: string;
  text: string;
  attachments?: { filename: string; content: Buffer; contentType: string; cid: string }[];
}

interface Definition extends EmailSample {
  resend: boolean;
  build: () => Message | Promise<Message>;
}

const NAME = "Asha Rao";
const EMAIL = "asha@example.com";
const CODE = "123456";
const QR_CID = "csc-event-pass-sample@csc";

/** 4 pm to 7 pm Indian time, two weeks from now. */
function sampleEvent() {
  const day = new Date(Date.now() + 14 * 86_400_000).toISOString().slice(0, 10);
  return {
    eventTitle: "CSC Connect Sample Event",
    eventCategory: "Networking",
    startsAt: `${day}T16:00:00+05:30`,
    endsAt: `${day}T19:00:00+05:30`,
    venue: "Sample Venue",
    location: "Coimbatore, Tamil Nadu",
    admission: "paid",
    priceMinor: 79_900,
  };
}

const booking = () => ({ name: NAME, reference: "CSC-EVT-SAMPLE", ...sampleEvent() });
const claim = (status: string) => ({ name: NAME, reference: "CSC-CLAIM-SAMPLE", email: EMAIL, status, designation: "founder", applicantType: "new_applicant", startupAffiliation: "Sample Startup" });
const consultation = (status: string) => ({ name: NAME, reference: "CSC-CONSULT-SAMPLE", status, startupName: "Sample Startup", goal: "Help with the first pitch" });
const startup = (status: string) => ({ name: NAME, reference: "CSC-STARTUP-SAMPLE", status, startupName: "Sample Startup", industry: "Manufacturing", description: "Made-up startup used only for this preview." });
const review = (status: string) => ({ name: NAME, reference: "CSC-REVIEW-SAMPLE", status, rating: 5, review: "A made-up review used only for this preview." });
const agreement = () => ({
  agreementId: "sample",
  referenceCode: "CSC-AGR-SAMPLE",
  title: "Sample Event Partnership Agreement",
  recipientEmail: EMAIL,
  recipientName: NAME,
  signedName: NAME,
  signedAt: new Date().toISOString(),
  agreementUrl: emailConfiguration().base,
});

/** An email from the notification queue. */
function queued(key: TemplateKey, group: string, label: string, when: string, payload: () => Record<string, unknown>, id: string = key): Definition {
  return { id, group, label, when, resend: usesResend(key), build: () => renderNotification(key, payload()) };
}

/** An email about an online meeting of the team. */
function teamMeeting(id: TeamMeetingTemplate, label: string, when: string, more: Record<string, unknown> = {}): Definition {
  const { startsAt, endsAt } = sampleEvent();
  const details = { meetingId: "sample", revision: 0, name: NAME, title: "Sample Team Meeting", purpose: "What every desk has done this month, and the plan for the next event.", agenda: "News from every desk\nPlan for the next event\nOpen questions", startsAt, endsAt, meetLink: "https://meet.google.com/abc-defg-hij", accessFor: "coimbatorestartup.operations@gmail.com", attachmentName: "Team Briefing.pdf" };
  return { id, group: TEAM, label, when, resend: true, build: () => renderTeamMeetingEmail(id, { ...details, ...more }) };
}

/** An email that is sent at once, without the queue. */
function direct(id: string, group: string, label: string, when: string, build: () => Message, resend = false): Definition {
  return { id, group, label, when, resend, build };
}

const ACCOUNT = "Account and Security";
const MEMBERSHIP = "Membership";
const EVENTS = "Events";
const PAYMENTS = "Payments";
const CONSULTATIONS = "Consultations";
const STARTUPS = "Startups and Reviews";
const AGREEMENTS = "Agreements and Administration";
const TEAM = "Team Meetings";
const ALERTS = "Alerts to the Organisers";

const definitions: Definition[] = [
  queued("FirstLoginWelcome", ACCOUNT, "Welcome", "After a member signs in for the first time.", () => ({ name: NAME })),
  direct("ConfirmAccount", ACCOUNT, "Confirm New Account", "When someone creates an account with an email address and password.", () => signupConfirmationMessage({ name: NAME, confirmUrl: emailConfiguration().base })),
  direct("SignInCode", ACCOUNT, "Sign-In Code", "When someone signs in with a one-time code.", () => securityCodeMessage({ code: CODE, name: NAME, purpose: "login" })),
  direct("PasswordCode", ACCOUNT, "Password Change Code", "When a member changes the password in Settings.", () => securityCodeMessage({ code: CODE, name: NAME, purpose: "password_change" })),
  direct("EmailCode", ACCOUNT, "Confirm Email Address", "When a member adds or changes the email address.", () => emailConfirmationCodeMessage(CODE)),
  direct("EmailChanged", ACCOUNT, "Email Address Changed", "To the previous address, right after the change.", () => emailChangedMessage({ newEmail: EMAIL, name: NAME })),
  direct("PasswordReset", ACCOUNT, "Reset Password", "When someone uses Forgot Password.", () => passwordRecoveryMessage({ actionLink: emailConfiguration().base, name: NAME })),
  direct("PhoneVerified", ACCOUNT, "Mobile Number Verified", "After a member confirms a mobile number.", () => phoneVerifiedMessage({ name: NAME, e164: "919876500001" })),

  queued("MembershipApplicationReceived", MEMBERSHIP, "Application Received", "After a member sends a membership application.", () => claim("claim_submitted")),
  queued("MembershipMoreInformation", MEMBERSHIP, "Application Under Review", "When an application is set to Under Review.", () => claim("pending_verification")),
  queued("MembershipApproved", MEMBERSHIP, "Membership Card Ready", "When the membership becomes active.", () => ({ name: NAME, reference: "CSC-MEMBER-SAMPLE", membershipNumber: "CSC-MEMBER-SAMPLE", status: "active" })),
  queued("MembershipRejected", MEMBERSHIP, "Application Not Approved", "When an application is not approved.", () => claim("rejected")),
  queued("MembershipStatusChanged", MEMBERSHIP, "Membership Status Changed", "When a membership is suspended, revoked or changed in another way.", () => ({ name: NAME, reference: "CSC-MEMBER-SAMPLE", membershipNumber: "CSC-MEMBER-SAMPLE", status: "suspended" })),

  queued("EventPublishedBroadcast", EVENTS, "New Event Announced", "To members, when a new event is published.", () => ({ ...sampleEvent(), registrationState: "open", description: "Made-up event used only for this preview." })),
  queued("EventRSVPReceived", EVENTS, "Registration Received", "When a booking is stored but still has to be confirmed.", () => ({ ...booking(), status: "submitted" })),
  {
    ...queued("EventConfirmed", EVENTS, "Registration Confirmed with QR Pass", "When the place is confirmed. For paid events, the receipt and invoice are attached.", () => ({})),
    build: async () => ({
      ...renderNotification("EventConfirmed", { ...booking(), email: EMAIL, status: "confirmed", eventPassQrCid: QR_CID, receiptAttached: true }),
      attachments: [{
        filename: "CSC-EventPass-QR-SAMPLE.png",
        // An all-zero token belongs to nobody, so scanning this code at the entrance is refused.
        content: await QRCode.toBuffer(buildEventPassQrPayload("0".repeat(64)), { ...PASS_QR_STYLE, type: "png", width: 440 }),
        contentType: "image/png",
        cid: QR_CID,
      }],
    }),
  },
  queued("EventWaitlisted", EVENTS, "Added to the Waitlist", "When a booking is moved to the waitlist.", () => ({ ...booking(), status: "waitlisted" })),
  direct("WaitlistSeat", EVENTS, "Seat Available from the Waitlist", "When an administrator sends a payment link to someone on the waitlist.", () => {
    const event = sampleEvent();
    return waitlistSeatMessage({
      eventTitle: event.eventTitle,
      name: NAME,
      email: EMAIL,
      when: formatEventRange(event.startsAt, event.endsAt),
      where: `${event.venue}, ${event.location}`,
      price: "₹799",
      link: `${emailConfiguration().base}/events`,
      expires: new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "long", year: "numeric", hour: "numeric", minute: "2-digit" }).format(new Date(Date.now() + 3 * 86_400_000)),
    });
  }, true),
  queued("EventReminder", EVENTS, "Event Reminder", "Shortly before the event, to everyone with a confirmed place.", () => ({ ...booking(), status: "confirmed" })),
  queued("EventUpdated", EVENTS, "Event Details Changed", "When the title, date, time or venue of a published event changes.", () => ({ ...booking(), status: "confirmed", previousStartsAt: new Date(Date.parse(sampleEvent().startsAt) - 7 * 86_400_000).toISOString() })),
  queued("EventCancelled", EVENTS, "Event Cancelled", "To everyone who booked, when the whole event is cancelled.", () => ({ ...booking(), eventCancelled: true }), "EventCancelled"),
  queued("EventCancelled", EVENTS, "Booking Cancelled", "When one person's booking is cancelled.", () => ({ ...booking(), status: "cancelled" }), "BookingCancelled"),
  queued("EventReviewRequest", EVENTS, "Rating Request", "After the event has ended.", () => { const { eventTitle, endsAt } = sampleEvent(); return { name: NAME, eventTitle, endsAt }; }),

  queued("GuestEmailVerification", PAYMENTS, "Confirm Email Before Payment", "When a guest starts a paid booking without an account.", () => ({ verificationCode: CODE, verificationUrl: "/events" })),

  queued("ConsultationReceived", CONSULTATIONS, "Request Received", "After a member asks for a consultation.", () => consultation("submitted")),
  queued("ConsultationApproved", CONSULTATIONS, "Request Approved", "When the team approves the request.", () => consultation("approved")),
  queued("ConsultationMoreInformation", CONSULTATIONS, "More Information Needed", "When the team needs more details.", () => consultation("pending")),
  queued("ConsultationScheduled", CONSULTATIONS, "Meeting Scheduled", "When the team sets the date and time.", () => ({ ...consultation("scheduled"), scheduledAt: sampleEvent().startsAt, mode: "online", meetingLocation: "Google Meet" })),
  queued("ConsultationCancelled", CONSULTATIONS, "Meeting Changed or Cancelled", "When the request is declined or cancelled.", () => consultation("cancelled")),

  queued("StartupSubmissionReceived", STARTUPS, "Startup Submission Received", "After a member sends a startup for the directory.", () => startup("submitted")),
  queued("StartupApproved", STARTUPS, "Startup Published", "When the startup appears in the directory.", () => startup("published")),
  queued("StartupStatusChanged", STARTUPS, "Startup Listing Changed", "When a listing is archived or changed in another way.", () => startup("archived")),
  queued("CommunityReviewReceived", STARTUPS, "Review Received", "After a member writes a review.", () => review("pending")),
  queued("ReviewModerationResult", STARTUPS, "Review Decision", "When the team approves or rejects a review.", () => review("approved")),

  direct("AgreementInvitation", AGREEMENTS, "Agreement to Sign", "When an agreement is sent for signing.", () => agreementInvitationMessage({ ...agreement(), signingUrl: emailConfiguration().base, withPdf: true })),
  direct("AgreementSigned", AGREEMENTS, "Signed Agreement", "To the person who signed, with the signed PDF attached.", () => signedAgreementMessage(agreement())),
  direct("AgreementCopy", AGREEMENTS, "Copy of an Agreement", "When an administrator sends a signer the current PDF again, here after an amendment.", () => agreementCopyMessage({ ...agreement(), amendedAt: new Date().toISOString() })),
  direct("AdministratorInvitation", AGREEMENTS, "Administrator Invitation", "When someone is invited to help run the site.", () => {
    const { subject, html, text } = buildAdminInvitationEmail({ id: "sample", token: "sample", role: "event_manager", expiresAt: new Date(Date.now() + 3 * 86_400_000), fullName: NAME });
    return { subject, html, text };
  }, true),

  teamMeeting("TeamMeetingInvitation", "Meeting Invitation", "When the Super Admin sends the invitation of a team meeting. A calendar file is attached."),
  teamMeeting("TeamMeetingUpdated", "Meeting Changed", "When the date, time, link or topics change after the invitation was sent.", { previousStartsAt: new Date(Date.parse(sampleEvent().startsAt) - 2 * 86_400_000).toISOString() }),
  teamMeeting("TeamMeetingReminder", "Meeting Reminder", "When the Super Admin presses Send Reminder."),
  teamMeeting("TeamMeetingNotes", "Meeting Notes", "When the Super Admin sends what was decided and who does what.", { email: "coimbatorestartup.brand@gmail.com", decisions: "One main event in every second month\nSponsors are fixed before ticket sales start", tasks: [{ what: "Ask the first three colleges", who: "coimbatorestartup.partnerships@gmail.com", until: sampleEvent().startsAt.slice(0, 10) }, { what: "Prepare the poster", who: "coimbatorestartup.brand@gmail.com", until: "" }] }),
  teamMeeting("TeamMeetingCancelled", "Meeting Cancelled", "When a meeting is cancelled after the invitation was sent."),

  queued("MembershipAdminAlert", ALERTS, "New Membership Application", "When a member sends an application.", () => claim("claim_submitted")),
  queued("EventRSVPAdminAlert", ALERTS, "New Event Registration", "When someone books an event.", () => ({ ...booking(), status: "confirmed" })),
  queued("PaymentNeedsAttention", ALERTS, "Payment Without a Ticket", "When a payment arrives but the ticket cannot be issued, for example because the event is full.", () => {
    const { name, eventTitle } = booking();
    return { name, eventTitle, reference: "CSC-ORD-SAMPLE000001", email: EMAIL, phone: "+91 98765 43210", priceMinor: 79_900, reviewNote: "The event is full: 60 of 60 seats are taken and this booking needs 1." };
  }),
  queued("ConsultationAdminAlert", ALERTS, "New Consultation Request", "When a member asks for a consultation.", () => consultation("submitted")),
  queued("StartupAdminAlert", ALERTS, "New Startup Submission", "When a member sends a startup for the directory.", () => startup("submitted")),
  queued("ReviewAdminAlert", ALERTS, "New Review", "When a member writes a review.", () => review("pending")),
  direct("AgreementSignedAlert", ALERTS, "Agreement Signed", "When someone signs an agreement.", () => agreementSignedAlertMessage(agreement())),
];

export const EMAIL_SAMPLES: EmailSample[] = definitions.map(({ id, group, label, when }) => ({ id, group, label, when }));

/** Builds one sample email, or returns null when there is no email with this id. */
export async function buildEmailSample(id: string) {
  const found = definitions.find((item) => item.id === id);
  if (!found) return null;
  const { group, label, when, resend, build } = found;
  return { id, group, label, when, resend, message: await build() };
}

/** The email as a page for the preview: attached pictures are placed inside it and links open in a new tab. */
export function previewHtml({ html, attachments = [] }: Message): string {
  const page = attachments.reduce((text, file) => text.replaceAll(`cid:${file.cid}`, `data:${file.contentType};base64,${file.content.toString("base64")}`), html);
  return page.replace(/<head>/i, '<head><base target="_blank">');
}
