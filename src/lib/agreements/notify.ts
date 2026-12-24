import "server-only";
import { sendCommunityEmail } from "@/lib/notifications/email";
import { emailConfiguration } from "@/lib/notifications/config";
import { dispatchTeamWhatsAppAlert } from "@/lib/services/team-alerts";
import { renderMerakiEditorialEmail } from "@/lib/notifications/template-meraki";
import { escapeHtml } from "@/lib/notifications/email-components";
import { enqueueWhatsAppNotification } from "@/lib/notifications/whatsapp-outbox";
import { formatIndianDate, formatSignedTime } from "@/lib/agreements/dates";
import { htmlDetails } from "@/lib/notifications/templates";
import { CSC_WHATSAPP_FOOTER } from "@/lib/services/community-pulse";

interface AgreementInvitation {
  recipientEmail: string;
  recipientName: string;
  title: string;
  referenceCode: string;
  signingUrl: string;
  /** Whether the PDF is attached, so that the email mentions it. */
  withPdf?: boolean;
}

/** A PDF as an email attachment. */
export interface AgreementFile {
  filename: string;
  pdf: Buffer;
}
const attachment = ({ filename, pdf }: AgreementFile) => ({ filename, content: pdf, contentType: "application/pdf" });

/** The email that asks someone to read and sign an agreement. */
export function agreementInvitationMessage(input: AgreementInvitation) {
  const c = emailConfiguration();
  const subject = `Action Required: Sign ${input.title} (${input.referenceCode})`;
  const text = [
    `Hello ${input.recipientName},`,
    "",
    `Coimbatore Startup Community (CSC Circle) has prepared an official digital agreement for your review and electronic signature:`,
    `Document: ${input.title}`,
    `Reference: ${input.referenceCode}`,
    "",
    `Please open the secure link below, log in with this email address (${input.recipientEmail}), review the full agreement, optionally upload your organization logo, and submit your digital signature:`,
    input.signingUrl,
    ...(input.withPdf ? ["", "The full agreement is attached as a PDF, so that you can read it first."] : []),
    "",
    `Warm regards,`,
    `Coimbatore Startup Community (CSC Circle)`,
  ].join("\n");

  const detailsHtml = `
    <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="margin:16px 0;border-collapse:collapse;font-size:13px;">
      <tr>
        <td style="padding:10px 14px;color:#64748b;font-weight:600;width:35%;border-bottom:1px solid #e2e8f0;">Agreement</td>
        <td style="padding:10px 14px;color:#0f172a;font-weight:700;border-bottom:1px solid #e2e8f0;">${escapeHtml(input.title)}</td>
      </tr>
      <tr>
        <td style="padding:10px 14px;color:#64748b;font-weight:600;border-bottom:1px solid #e2e8f0;">Reference Code</td>
        <td style="padding:10px 14px;color:#0f172a;font-family:monospace;font-weight:700;border-bottom:1px solid #e2e8f0;">${escapeHtml(input.referenceCode)}</td>
      </tr>
      <tr>
        <td style="padding:10px 14px;color:#64748b;font-weight:600;border-bottom:1px solid #e2e8f0;">Signer Account</td>
        <td style="padding:10px 14px;color:#0f172a;border-bottom:1px solid #e2e8f0;">${escapeHtml(input.recipientEmail)}</td>
      </tr>
      <tr>
        <td style="padding:10px 14px;color:#64748b;font-weight:600;">Status</td>
        <td style="padding:10px 14px;color:#0d9488;font-weight:700;">Pending Electronic Signature</td>
      </tr>
    </table>
  `;

  const html = renderMerakiEditorialEmail({
    base: c.base,
    support: c.support,
    badgeText: "CSC DIGITAL AGREEMENT ✦",
    headline: "Action Required: Digital Signature",
    headlineItalic: input.title,
    greeting: `Hello ${input.recipientName},`,
    body: `Coimbatore Startup Community (CSC Circle) has prepared an official digital agreement for your review and electronic execution. Please access your secure signing portal below using ${input.recipientEmail} to inspect all terms, review governance clauses, optionally upload your organization logo, and execute your binding digital signature.${input.withPdf ? "\n\nThe full agreement is attached as a PDF, so that you can read it first." : ""}`,
    buttonText: "Review & Sign Agreement",
    buttonUrl: input.signingUrl,
    htmlDetailsContent: detailsHtml,
    thumbtackNote: "Electronic signatures are valid under Section 10A of the Information Technology Act, 2000.",
    gridNote: "Please read and accept each section, then sign with your full name. You receive the signed PDF by email.",
  });

  return { subject: subject.slice(0, 170), text, html };
}

/** Sends the signing link with the agreement attached as a PDF. Returns whether the email was sent. */
export async function sendAgreementInvitationEmail(input: AgreementInvitation, file: AgreementFile | null): Promise<boolean> {
  try {
    if (!emailConfiguration().enabled) return false;
    await sendCommunityEmail({
      to: input.recipientEmail,
      ...agreementInvitationMessage({ ...input, withPdf: Boolean(file) }),
      attachments: file ? [attachment(file)] : undefined,
      notificationId: `agr-inv-${input.referenceCode.replace(/[^a-zA-Z0-9-]/g, "")}-${Date.now()}`,
    });
    return true;
  } catch (err) {
    console.error("[agreements] invitation email failed:", err instanceof Error ? err.message : "unknown error");
    return false;
  }
}

/**
 * WhatsApp copy of the signing invitation. Best-effort and only ever called from the same
 * explicit admin action as the email (Send for Signing / Resend), never automatically.
 * Skips quietly when no WhatsApp number is on file.
 */
export async function sendAgreementInvitationWhatsApp(input: {
  recipientWhatsapp: string;
  recipientName: string;
  title: string;
  referenceCode: string;
  signingUrl: string;
}): Promise<{ sent: boolean; reason?: string }> {
  const phone = (input.recipientWhatsapp ?? "").trim();
  if (!phone) return { sent: false, reason: "no_whatsapp_number" };

  const text = [
    `Hello ${input.recipientName},`,
    "",
    "Coimbatore Startup Community has shared a digital agreement for your review and e-signature.",
    "",
    `*Agreement:* ${input.title}`,
    `*Reference:* ${input.referenceCode}`,
    "",
    "Please open the secure link and log in with the email address this agreement was issued to:",
    input.signingUrl,
    "",
    CSC_WHATSAPP_FOOTER,
  ].join("\n");

  const result = await enqueueWhatsAppNotification({
    recipientPhone: phone,
    text,
    messageType: "agreement_invitation",
    name: input.recipientName,
    idempotencyKey: `agr-wa-${input.referenceCode}-${Date.now()}`,
    templateName: "csc_agreement_invite",
    templateVariables: [input.recipientName, input.title, input.referenceCode, input.signingUrl],
  });
  return result.success ? { sent: true } : { sent: false, reason: result.error ?? "enqueue_failed" };
}

interface SignedAgreement {
  agreementId: string;
  referenceCode: string;
  title: string;
  recipientEmail: string;
  recipientName: string;
  signedName: string;
  signedAt: string;
  /** The signer's own page, where the agreement can be read and downloaded at any time. */
  agreementUrl: string;
}

/** The email with the signed PDF for the person who signed. */
export function signedAgreementMessage(input: SignedAgreement) {
  const c = emailConfiguration();
  const signerSubject = `Signed Copy: ${input.title} (${input.referenceCode})`;
  const signerText = [
    `Hello ${input.signedName},`,
    "",
    `Thank you for digitally signing "${input.title}" (${input.referenceCode}) with Coimbatore Startup Community.`,
    `Signed on: ${formatSignedTime(input.signedAt)}`,
    "",
    `Your signed PDF copy with the certificate of the electronic signature is attached to this email.`,
    `Open or download it at any time: ${input.agreementUrl}`,
    `Check its seal: ${c.base}/agreements/verify`,
    "",
    `Warm regards,`,
    `Coimbatore Startup Community (CSC Circle)`,
  ].join("\n");

  const signerDetailsHtml = `
    <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="margin:16px 0;border-collapse:collapse;font-size:13px;">
      <tr>
        <td style="padding:10px 14px;color:#64748b;font-weight:600;width:35%;border-bottom:1px solid #e2e8f0;">Agreement</td>
        <td style="padding:10px 14px;color:#0f172a;font-weight:700;border-bottom:1px solid #e2e8f0;">${escapeHtml(input.title)}</td>
      </tr>
      <tr>
        <td style="padding:10px 14px;color:#64748b;font-weight:600;border-bottom:1px solid #e2e8f0;">Reference Code</td>
        <td style="padding:10px 14px;color:#0f172a;font-family:monospace;font-weight:700;border-bottom:1px solid #e2e8f0;">${escapeHtml(input.referenceCode)}</td>
      </tr>
      <tr>
        <td style="padding:10px 14px;color:#64748b;font-weight:600;border-bottom:1px solid #e2e8f0;">Signer</td>
        <td style="padding:10px 14px;color:#0f172a;font-weight:600;border-bottom:1px solid #e2e8f0;">${escapeHtml(input.signedName)}</td>
      </tr>
      <tr>
        <td style="padding:10px 14px;color:#64748b;font-weight:600;border-bottom:1px solid #e2e8f0;">Signed Timestamp</td>
        <td style="padding:10px 14px;color:#0f172a;font-family:monospace;border-bottom:1px solid #e2e8f0;">${escapeHtml(formatSignedTime(input.signedAt))}</td>
      </tr>
      <tr>
        <td style="padding:10px 14px;color:#64748b;font-weight:600;">Execution Status</td>
        <td style="padding:10px 14px;color:#059669;font-weight:700;">Sealed &amp; Certified</td>
      </tr>
    </table>
  `;

  const signerHtml = renderMerakiEditorialEmail({
    base: c.base,
    support: c.support,
    badgeText: "DIGITALLY SIGNED & SEALED ✦",
    headline: "Agreement Executed Successfully",
    headlineItalic: input.title,
    greeting: `Hello ${input.signedName},`,
    body: `Thank you for digitally executing ${input.title} (Reference: ${input.referenceCode}) with Coimbatore Startup Community. Your signed PDF copy with its SHA-256 seal and the certificate of the electronic signature is attached to this email for your records.`,
    buttonText: "Open Your Agreement",
    buttonUrl: input.agreementUrl,
    htmlDetailsContent: signerDetailsHtml,
    thumbtackNote: "CSC keeps the signed text unchanged. Anyone can check the seal printed on your copy.",
    gridNote: "You can open and download the signed agreement at any time with the link you used for signing.",
  });

  return { subject: signerSubject.slice(0, 170), text: signerText, html: signerHtml };
}

/** The email that tells the organisers about a new signature. */
export function agreementSignedAlertMessage(input: SignedAgreement) {
  const c = emailConfiguration();
  const adminUrl = `${c.base}/admin/agreements/${input.agreementId}`;
  const adminDetailsHtml = `
    <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="margin:16px 0;border-collapse:collapse;font-size:13px;">
      <tr>
        <td style="padding:10px 14px;color:#64748b;font-weight:600;width:35%;border-bottom:1px solid #e2e8f0;">Agreement</td>
        <td style="padding:10px 14px;color:#0f172a;font-weight:700;border-bottom:1px solid #e2e8f0;">${escapeHtml(input.title)}</td>
      </tr>
      <tr>
        <td style="padding:10px 14px;color:#64748b;font-weight:600;border-bottom:1px solid #e2e8f0;">Reference Code</td>
        <td style="padding:10px 14px;color:#0f172a;font-family:monospace;font-weight:700;border-bottom:1px solid #e2e8f0;">${escapeHtml(input.referenceCode)}</td>
      </tr>
      <tr>
        <td style="padding:10px 14px;color:#64748b;font-weight:600;border-bottom:1px solid #e2e8f0;">Signer Name</td>
        <td style="padding:10px 14px;color:#0f172a;font-weight:600;border-bottom:1px solid #e2e8f0;">${escapeHtml(input.signedName)}</td>
      </tr>
      <tr>
        <td style="padding:10px 14px;color:#64748b;font-weight:600;border-bottom:1px solid #e2e8f0;">Signer Email</td>
        <td style="padding:10px 14px;color:#0f172a;border-bottom:1px solid #e2e8f0;">${escapeHtml(input.recipientEmail)}</td>
      </tr>
      <tr>
        <td style="padding:10px 14px;color:#64748b;font-weight:600;">Signed At</td>
        <td style="padding:10px 14px;color:#0f172a;font-family:monospace;">${escapeHtml(formatSignedTime(input.signedAt))}</td>
      </tr>
    </table>
  `;

  const adminHtml = renderMerakiEditorialEmail({
    base: c.base,
    support: c.support,
    badgeText: "CSC LEADERSHIP ALERT ✦",
    headline: "Digital Agreement Signed",
    headlineItalic: input.title,
    greeting: "Hello CSC Leadership,",
    body: `An official digital agreement has just been digitally executed by ${input.signedName} (${input.recipientEmail}). The audit-certified PDF copy is attached, and the agreement has been marked as signed in the registry.`,
    buttonText: "Open Admin Agreement Console",
    buttonUrl: adminUrl,
    htmlDetailsContent: adminDetailsHtml,
    thumbtackNote: "The time, the IP address and the device of the signature are saved with the agreement.",
  });

  return {
    subject: `Agreement Signed: ${input.signedName} — ${input.referenceCode}`.slice(0, 170),
    text: [
      `Agreement ${input.referenceCode} (${input.title}) has been digitally signed.`,
      `Signer: ${input.signedName} (${input.recipientEmail})`,
      `Signed on: ${formatSignedTime(input.signedAt)}`,
      `Admin Link: ${adminUrl}`,
      "",
      `The signed PDF copy is attached.`,
    ].join("\n"),
    html: adminHtml,
  };
}

/** The email that sends a signer the current PDF again, for example after the text was amended. */
export function agreementCopyMessage(input: SignedAgreement & { amendedAt?: string | null }) {
  const c = emailConfiguration();
  const amendedOn = input.amendedAt ? formatIndianDate(input.amendedAt) : "";
  const text = amendedOn
    ? `The text was amended on ${amendedOn}. The amendment record at the end of the PDF lists every change, and the signed original is attached as well. Please read both. If you do not agree with a change, reply to this email.`
    : "It contains your signature and the certificate with its seal. Please keep it for your records.";
  return {
    subject: `Your Agreement: ${input.title} (${input.referenceCode})`.slice(0, 170),
    text: [
      `Hello ${input.signedName},`,
      "",
      `Attached is the current PDF of your agreement "${input.title}" (${input.referenceCode}) with Coimbatore Startup Community.`,
      "",
      text,
      "",
      `Open or download it at any time: ${input.agreementUrl}`,
      `Check its seal: ${c.base}/agreements/verify`,
      "",
      "Coimbatore Startup Community (CSC Circle)",
    ].join("\n"),
    html: renderMerakiEditorialEmail({
      base: c.base,
      support: c.support,
      badgeText: "CSC DIGITAL AGREEMENT ✦",
      headline: amendedOn ? "Your Amended Agreement" : "Your Signed Agreement",
      headlineItalic: input.title,
      greeting: `Hello ${input.signedName},`,
      body: `Attached is the current PDF of your agreement ${input.title} (Reference: ${input.referenceCode}) with Coimbatore Startup Community.\n\n${text}`,
      htmlDetailsContent: htmlDetails([
        ["Agreement", input.title],
        ["Reference", input.referenceCode],
        ["Signed on", formatSignedTime(input.signedAt)],
        ...(amendedOn ? [["Amended on", amendedOn] as [string, string]] : []),
      ]),
      buttonText: "Open Your Agreement",
      buttonUrl: input.agreementUrl,
      thumbtackNote: "Anyone can check the seal printed in the certificate of your agreement.",
    }),
  };
}

/** Returns whether the email was sent. */
export async function sendAgreementCopyEmail(input: SignedAgreement & { amendedAt?: string | null }, files: AgreementFile[]): Promise<boolean> {
  try {
    if (!emailConfiguration().enabled) return false;
    await sendCommunityEmail({
      to: input.recipientEmail,
      ...agreementCopyMessage(input),
      notificationId: `agr-copy-${input.referenceCode.replace(/[^a-zA-Z0-9-]/g, "")}-${Date.now()}`,
      attachments: files.map(attachment),
    });
    return true;
  } catch (err) {
    console.error("[agreements] copy email failed:", err instanceof Error ? err.message : "unknown error");
    return false;
  }
}

/** Sends the signed PDF to the signer and tells the organisers. Returns whether the signer's email was sent. */
export async function sendSignedAgreementEmailsAndAlerts(input: SignedAgreement & { pdfBuffer: Buffer }): Promise<boolean> {
  const c = emailConfiguration();
  const adminUrl = `${c.base}/admin/agreements/${input.agreementId}`;
  const reference = input.referenceCode.replace(/[^a-zA-Z0-9-]/g, "");
  const attachments = [{ filename: `${input.referenceCode}.pdf`, content: input.pdfBuffer, contentType: "application/pdf" }];

  let emailed = false;
  if (c.enabled) {
    emailed = await sendCommunityEmail({
      to: input.recipientEmail,
      ...signedAgreementMessage(input),
      notificationId: `agr-signed-user-${reference}-${Date.now()}`,
      attachments,
    }).then(() => true, (err) => { console.warn("[agreements] signer email error:", err); return false; });

    if (c.support && c.support.toLowerCase() !== input.recipientEmail.toLowerCase()) {
      await sendCommunityEmail({
        to: c.support,
        ...agreementSignedAlertMessage(input),
        notificationId: `agr-signed-adm-${reference}-${Date.now()}`,
        attachments,
      }).catch((err) => console.warn("[agreements] admin email error:", err));
    }
  }

  void dispatchTeamWhatsAppAlert({
    type: "collaboration_proposed",
    title: "Digital Agreement Signed",
    fields: {
      Reference: input.referenceCode,
      Agreement: input.title,
      "Signed By": input.signedName,
      Email: input.recipientEmail,
      "Signed On": formatSignedTime(input.signedAt),
    },
    actionUrl: adminUrl,
  }).catch((err) => console.warn("[agreements] whatsapp alert error:", err));
  return emailed;
}
