#!/usr/bin/env node
/**
 * Rebuilds the text of the existing DRAFT event-collaboration agreements with the current template
 * (so newly added clauses appear in the admin preview), and recomputes each document hash.
 *
 *   node scripts/refresh-event-agreement-drafts.mjs            # dry run
 *   node scripts/refresh-event-agreement-drafts.mjs --apply    # updates draft rows
 *
 * Safety: only rows with status = 'draft' are touched. Nothing is emailed or sent. A row that has
 * already been issued, signed or voided is never modified.
 * Reads SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY from .env.local (never printed). Node >= 22.6.
 */
import { createHash } from "node:crypto";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createClient } from "@supabase/supabase-js";
import { buildAgreementSections } from "../src/lib/agreements/templates.ts";

process.loadEnvFile(join(dirname(fileURLToPath(import.meta.url)), "..", ".env.local"));
const APPLY = process.argv.includes("--apply");
const EVENT_NAME = "Women Entrepreneurs Networking Meet"; // matches the poster
const OLD_EVENT_NAMES = ["Women Entrepreneurs Networking Meetup"];

// Partner WhatsApp numbers are personal data and this repository is public, so they are never written
// into the code. Pass them at run time, e.g.
//   node scripts/refresh-event-agreement-drafts.mjs --apply --whatsapp=partner@example.com:+91XXXXXXXXXX
// Each value is matched on the sign-in email the agreement is locked to.
const WHATSAPP_BY_EMAIL = Object.fromEntries(
  process.argv
    .filter((a) => a.startsWith("--whatsapp="))
    .map((a) => a.slice("--whatsapp=".length).split(":"))
    .filter(([email, number]) => email && /^\+\d{10,15}$/.test(number ?? ""))
    .map(([email, number]) => [email.toLowerCase().trim(), number]),
);
const OLD_CHECKOUT = /collected only through the official CSC Circle Razorpay checkout\./;
const NEW_CHECKOUT = "collected only through the CSC Circle Logic Intelligence Technologies Platform Checkout.";
const OLD_TICKETING = "Hosting the event page and Razorpay ticketing on CSC Circle,";
const NEW_TICKETING = "Hosting the event page and ticketing on the CSC Circle Logic Intelligence Technologies Platform Checkout,";

// Postgres stores JSON keys in its own order, so compare with sorted keys.
function stable(value) {
  if (Array.isArray(value)) return value.map(stable);
  if (value && typeof value === "object") return Object.fromEntries(Object.keys(value).sort().map((k) => [k, stable(value[k])]));
  return value;
}
const sameJson = (a, b) => JSON.stringify(stable(a)) === JSON.stringify(stable(b));

function canonicalHash(p) {
  const canonical = JSON.stringify({
    referenceCode: p.referenceCode,
    agreementType: p.agreementType,
    title: p.title,
    recipientEmail: p.recipientEmail.toLowerCase().trim(),
    effectiveDate: p.effectiveDate,
    sections: p.sections,
    signedName: null,
    signedAt: null,
  });
  return createHash("sha256").update(canonical).digest("hex");
}

const supabase = createClient(process.env.SUPABASE_URL ?? process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const { data: rows, error } = await supabase
  .from("digital_agreements")
  .select("id,reference_code,status,agreement_type,title,recipient_name,recipient_email,recipient_role,recipient_org,recipient_whatsapp,effective_date,duration_label,form_data,sections")
  .eq("agreement_type", "event_collaboration");
if (error) throw new Error(`lookup failed: ${error.message}`);

let changed = 0;
for (const row of rows ?? []) {
  if (row.form_data?.eventName !== EVENT_NAME && !OLD_EVENT_NAMES.includes(row.form_data?.eventName)) continue;
  if (row.status !== "draft") {
    console.log(`SKIP    ${row.recipient_org} (${row.reference_code}): status is ${row.status}, not draft`);
    continue;
  }
  // Platform wording in the stored form data, and the partner's WhatsApp number.
  const formData = { ...row.form_data, eventName: EVENT_NAME };
  for (const key of ["financialTerms", "cscResponsibilities"]) {
    if (typeof formData[key] === "string") {
      formData[key] = formData[key].replace(OLD_CHECKOUT, NEW_CHECKOUT).replace(OLD_TICKETING, NEW_TICKETING);
    }
  }
  const whatsapp = WHATSAPP_BY_EMAIL[row.recipient_email.toLowerCase().trim()] ?? row.recipient_whatsapp;
  const sections = buildAgreementSections({
    agreementType: "event_collaboration",
    recipientName: row.recipient_name,
    recipientRole: row.recipient_role,
    recipientOrg: row.recipient_org,
    recipientEmail: row.recipient_email,
    effectiveDate: row.effective_date,
    durationLabel: row.duration_label,
    formData,
  });
  const same = sameJson(sections, row.sections) && sameJson(formData, row.form_data) && whatsapp === row.recipient_whatsapp;
  console.log(`        WhatsApp number on file: ${whatsapp ? "yes" : "no"}${whatsapp !== row.recipient_whatsapp ? " (will change)" : ""}`);
  console.log(`${same ? "UNCHANGED" : APPLY ? "UPDATE " : "WOULD UPDATE"}  ${row.recipient_org} (${row.reference_code}): ${row.sections?.length ?? 0} -> ${sections.length} sections, status stays draft`);
  if (same || !APPLY) continue;
  const document_hash = canonicalHash({
    referenceCode: row.reference_code,
    agreementType: row.agreement_type,
    title: row.title,
    recipientEmail: row.recipient_email,
    effectiveDate: row.effective_date,
    sections,
  });
  const { error: updateError } = await supabase
    .from("digital_agreements")
    .update({ sections, form_data: formData, recipient_whatsapp: whatsapp, document_hash })
    .eq("id", row.id)
    .eq("status", "draft");
  if (updateError) throw new Error(`update failed for ${row.reference_code}: ${updateError.message}`);
  changed += 1;
}
console.log(APPLY ? `\nDone. ${changed} draft(s) updated. Nothing was sent.` : "\nDry run only. Re-run with --apply.");
