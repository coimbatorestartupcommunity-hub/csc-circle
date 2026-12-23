import "server-only";
import nodemailer from "nodemailer";
import { emailConfiguration, validEmail } from "@/lib/notifications/config";

let cachedTransport: ReturnType<typeof nodemailer.createTransport> | null = null;

export function createEmailTransport(forceNew = false) {
  if (cachedTransport && !forceNew && process.env.NODE_ENV !== "test") return cachedTransport;
  try {
    const c = emailConfiguration();
    cachedTransport = nodemailer.createTransport({
      host: c.host,
      port: c.port,
      secure: c.secure,
      ...(c.localCapture
        ? {}
        : {
            requireTLS: true,
            auth: { user: c.user, pass: c.password },
            tls: { minVersion: "TLSv1.2" as const, rejectUnauthorized: true },
          }),
      pool: true,
      maxConnections: 10,
      maxMessages: 100,
      rateDelta: 1000,
      rateLimit: 15,
      connectionTimeout: 6_000,
      greetingTimeout: 6_000,
      socketTimeout: 10_000,
      disableFileAccess: true,
      disableUrlAccess: true,
    });
    return cachedTransport;
  } catch {
    return null;
  }
}
export async function verifyEmailTransport() {
  const transport = createEmailTransport();
  if (!transport) throw new Error("EMAIL_CONFIGURATION_INVALID");
  return transport.verify();
}
/** Resend is used first once RESEND_API_KEY and RESEND_FROM_EMAIL are set; Gmail stays as the backup. */
export function resendConfiguration() {
  const key = process.env.RESEND_API_KEY?.trim() ?? "";
  const from = process.env.RESEND_FROM_EMAIL?.trim() ?? "";
  return key && validEmail(from) ? { key, from } : null;
}

type OutgoingEmail = Parameters<typeof sendCommunityEmail>[0];

/** Null means Resend refused the email, so Gmail may send it. A lost connection throws instead: the email may already be on its way. */
async function sendWithResend(config: { key: string; from: string }, sender: { name: string; replyTo: string }, input: OutgoingEmail) {
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${config.key}`, "Content-Type": "application/json", "Idempotency-Key": `csc-${input.notificationId}` },
    body: JSON.stringify({
      from: `${sender.name.replace(/[<>"]/g, "")} <${config.from}>`,
      to: [input.to],
      reply_to: sender.replyTo,
      subject: input.subject,
      text: input.text,
      html: input.html,
      // Comes back in Resend's delivery reports; see src/app/api/webhooks/resend.
      tags: [{ name: "notification_id", value: input.notificationId }],
      attachments: input.attachments?.map((a) => ({ filename: a.filename, content: a.content.toString("base64"), content_type: a.contentType, ...(a.cid ? { content_id: a.cid } : {}) })),
    }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) {
    console.error(`[email] Resend answered with status ${res.status}; using Gmail instead`);
    return null;
  }
  const { id } = (await res.json()) as { id?: string };
  return { messageId: id ?? "", accepted: [input.to], rejected: [] as string[] };
}

export async function sendCommunityEmail(input: { to: string; subject: string; text: string; html?: string; notificationId: string; attachments?: { filename: string; content: Buffer; contentType: string; cid?: string }[] }) {
  const c = emailConfiguration(); const transport = createEmailTransport();
  if (!c.enabled || !transport) throw new Error("EMAIL_DISABLED_OR_UNCONFIGURED");
  if (!validEmail(input.to) || /[\r\n]/.test(input.subject) || input.subject.length>180 || !/^[a-zA-Z0-9-]{1,100}$/.test(input.notificationId)) throw new Error("EMAIL_INPUT_INVALID");
  const resend = c.localCapture ? null : resendConfiguration();
  if (resend) {
    const sent = await sendWithResend(resend, { name: c.fromName, replyTo: c.support }, input);
    if (sent) return sent;
  }
  const senderDomain = c.from.slice(c.from.lastIndexOf("@") + 1).toLowerCase();
  return transport.sendMail({ from: { name: c.fromName, address: c.from }, replyTo: c.support, to: input.to, subject: input.subject, text: input.text, html: input.html, attachments: input.attachments, messageId: `<csc-${input.notificationId}@${senderDomain}>` });
}
