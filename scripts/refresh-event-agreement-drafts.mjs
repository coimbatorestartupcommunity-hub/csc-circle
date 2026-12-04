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
const EVENT_NAME = "Women Entrepreneurs Networking Meetup";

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
  .select("id,reference_code,status,agreement_type,title,recipient_name,recipient_email,recipient_role,recipient_org,effective_date,duration_label,form_data,sections")
  .eq("agreement_type", "event_collaboration");
if (error) throw new Error(`lookup failed: ${error.message}`);

let changed = 0;
for (const row of rows ?? []) {
  if (row.form_data?.eventName !== EVENT_NAME) continue;
  if (row.status !== "draft") {
    console.log(`SKIP    ${row.recipient_org} (${row.reference_code}): status is ${row.status}, not draft`);
    continue;
  }
  const sections = buildAgreementSections({
    agreementType: "event_collaboration",
    recipientName: row.recipient_name,
    recipientRole: row.recipient_role,
    recipientOrg: row.recipient_org,
    recipientEmail: row.recipient_email,
    effectiveDate: row.effective_date,
    durationLabel: row.duration_label,
    formData: row.form_data,
  });
  const same = JSON.stringify(sections) === JSON.stringify(row.sections);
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
    .update({ sections, document_hash })
    .eq("id", row.id)
    .eq("status", "draft");
  if (updateError) throw new Error(`update failed for ${row.reference_code}: ${updateError.message}`);
  changed += 1;
}
console.log(APPLY ? `\nDone. ${changed} draft(s) updated. Nothing was sent.` : "\nDry run only. Re-run with --apply.");
