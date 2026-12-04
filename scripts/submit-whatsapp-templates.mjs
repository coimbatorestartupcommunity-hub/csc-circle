#!/usr/bin/env node
/**
 * WhatsApp (Meta) template definitions with the redesigned CSC footer, and a submitter for MSG91.
 *
 *   node scripts/submit-whatsapp-templates.mjs            # dry run: prints each template
 *   node scripts/submit-whatsapp-templates.mjs --apply    # submits them to Meta for review via MSG91
 *
 * Meta reviews every template (usually minutes to 24 hours). Until a template is approved the app
 * keeps sending plain text (inside WhatsApp's 24 hour window). After approval, add the template
 * name to the MSG91_APPROVED_TEMPLATES env var (comma separated) on Vercel and redeploy.
 *
 * Design: no emoji, the three line CSC signature at the end of the body, and Meta's footer slot
 * (max 60 chars) carries "Powered by Logic Intelligence Technologies".
 * Reads MSG91_AUTH_KEY (or MSG91_AUTHKEY) and MSG91_WHATSAPP_INTEGRATED_NUMBER from .env.local.
 */
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

process.loadEnvFile(join(dirname(fileURLToPath(import.meta.url)), "..", ".env.local"));
const APPLY = process.argv.includes("--apply");
const ONLY = (process.argv.find((a) => a.startsWith("--only=")) || "").slice(7);
const FOOTER = "Powered by Logic Intelligence Technologies";
const SIGNATURE = "*Connect • Build • Grow*\nCoimbatore Startup Community";

export const TEMPLATES = [
  {
    // Meta only accepts one-time codes in the AUTHENTICATION category (UTILITY is rejected as INCORRECT_CATEGORY).
    // Its body, footer and copy-code button are fixed by Meta, so there is no custom body text here.
    name: "csc_login_otp",
    category: "AUTHENTICATION",
    authentication: true,
    body: "{{1}} is your verification code.",
    samples: ["123456"],
  },
  {
    name: "csc_agreement_invite",
    category: "UTILITY",
    body:
      "Hello {{1}},\n\n" +
      "Coimbatore Startup Community has shared a digital agreement for your review and e-signature.\n\n" +
      "*Agreement:* {{2}}\n*Reference:* {{3}}\n\n" +
      "Please open the secure link and sign in with the email address this agreement was issued to:\n{{4}}\n\n" +
      "This link is personal to you. Please do not forward it.\n\n" +
      SIGNATURE,
    samples: ["Janani", "Event Collaboration & Co-Hosting Agreement", "CSC-AGR-2026-ABC123", "https://csc.logicintelligencetechnologies.in/agreements/sign/example"],
  },
  {
    name: "csc_event_ticket_confirmed",
    category: "UTILITY",
    body:
      "Hello {{1}},\n\nYour registration is confirmed.\n\n" +
      "*Event:* {{2}}\n*Date:* {{3}}\n*Venue:* {{4}}\n*Reference:* {{5}}\n\n" +
      "Your QR entry pass has been emailed to you. Please show it at the entrance.\n\n" +
      SIGNATURE,
    samples: ["Priya", "Women Entrepreneurs Networking Meet", "Saturday, 19 December 2026, 4:00 PM", "Living Room, Coimbatore", "CSC-ORD-ABC12345"],
  },
  {
    name: "csc_event_pass_qr",
    category: "UTILITY",
    headerImage: "https://csc.logicintelligencetechnologies.in/brand/csc-circle-seal.png",
    body:
      "Hello {{1}},\n\nYour registration is confirmed. Your QR entry pass is shown above.\n\n" +
      "*Event:* {{2}}\n*Date:* {{3}}\n*Venue:* {{4}}\n*Reference:* {{5}}\n\n" +
      "Please show this QR at the entrance. The same pass is in your confirmation email and on the website under your profile.\n\n" +
      SIGNATURE,
    samples: ["Priya", "Women Entrepreneurs Networking Meet", "Saturday, 19 December 2026, 4:00 PM", "Living Room, Coimbatore", "CSC-ORD-ABC12345"],
  },
  {
    name: "csc_event_reminder",
    category: "UTILITY",
    body:
      "Hello {{1}},\n\nThis is a reminder that {{2}} takes place on {{3}} at {{4}}.\n\n" +
      "Please keep your QR entry pass ready for check-in. We look forward to seeing you.\n\n" +
      SIGNATURE,
    samples: ["Priya", "Women Entrepreneurs Networking Meet", "Saturday, 19 December 2026, 4:00 PM", "Living Room, Coimbatore"],
  },
];

function validate(t) {
  if (t.authentication) return [];
  const vars = [...t.body.matchAll(/\{\{(\d+)\}\}/g)].map((m) => Number(m[1]));
  const expected = vars.length;
  const problems = [];
  if (t.samples.length !== expected) problems.push(`needs ${expected} samples, has ${t.samples.length}`);
  if (/^\s*\{\{/.test(t.body) || /\}\}\s*$/.test(t.body)) problems.push("body must not start or end with a variable");
  if (FOOTER.length > 60) problems.push("footer over 60 chars");
  if (t.body.length > 1024) problems.push("body over 1024 chars");
  if (!/^[a-z0-9_]+$/.test(t.name)) problems.push("name must be lowercase letters, digits, underscores");
  return problems;
}

const key = process.env.MSG91_AUTH_KEY || process.env.MSG91_AUTHKEY;
const number = process.env.MSG91_WHATSAPP_INTEGRATED_NUMBER || "917550067712";
let failed = false;

for (const t of TEMPLATES) {
  if (ONLY && t.name !== ONLY) continue;
  const problems = validate(t);
  console.log(`\n=== ${t.name} (${t.category}) ${problems.length ? "INVALID: " + problems.join("; ") : "valid"}`);
  console.log(t.body.replace(/^/gm, "  | "));
  console.log(`  footer: ${FOOTER}`);
  if (problems.length) { failed = true; continue; }
  if (!APPLY) continue;
  if (!key) throw new Error("MSG91 auth key missing in .env.local");

  const res = await fetch("https://control.msg91.com/api/v5/whatsapp/client-panel-template/", {
    method: "POST",
    headers: { authkey: key, "Content-Type": "application/json", accept: "application/json" },
    body: JSON.stringify({
      integrated_number: number,
      template_name: t.name,
      language: "en",
      category: t.category,
      button_url: false,
      components: t.authentication
        ? [
            { type: "BODY", add_security_recommendation: true },
            { type: "FOOTER", code_expiration_minutes: 10 },
            { type: "BUTTONS", buttons: [{ type: "OTP", otp_type: "COPY_CODE", text: "Copy code" }] },
          ]
        : [
        ...(t.headerImage ? [{ type: "HEADER", format: "IMAGE", example: { header_handle: [t.headerImage] } }] : []),
        { type: "BODY", text: t.body, example: { body_text: [t.samples] } },
        { type: "FOOTER", text: FOOTER },
      ],
    }),
  });
  const text = await res.text();
  console.log(`  -> HTTP ${res.status}: ${text.slice(0, 300)}`);
  if (!res.ok) failed = true;
}
if (!APPLY) console.log("\nDry run only. Re-run with --apply to submit to Meta via MSG91.");
if (failed) process.exitCode = 1;
