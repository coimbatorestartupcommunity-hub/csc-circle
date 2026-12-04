#!/usr/bin/env node
/**
 * Creates the two DRAFT event-collaboration agreements for the
 * "Women Entrepreneurs Networking Meet" (19 Dec 2026).
 *
 *   node scripts/seed-event-agreements.mjs            # dry run, prints what would be created
 *   node scripts/seed-event-agreements.mjs --apply    # writes drafts (+ partner logos) to Supabase
 *
 * Safety:
 *  - Drafts only. Nothing is emailed or WhatsApp'd. Issuing happens ONLY when an admin clicks
 *    "Send for Signing" on /admin/agreements/<id>.
 *  - Idempotent: a partner that already has a non-voided event_collaboration agreement for this
 *    event is skipped.
 *  - Reads SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY from .env.local (never printed).
 *
 * Node >= 22.6 is required (this imports the TypeScript template file directly).
 */
import { createHash, randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createClient } from "@supabase/supabase-js";
import sharp from "sharp";
import {
  AGREEMENT_TYPE_META,
  buildAgreementSections,
} from "../src/lib/agreements/templates.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
process.loadEnvFile(join(root, ".env.local"));

const APPLY = process.argv.includes("--apply");
const EVENT_NAME = "Women Entrepreneurs Networking Meet";
const EVENT_DATE = "19 December 2026 (Saturday), 4:00 PM to 7:00 PM IST";
const EVENT_VENUE = "Living Room, Coimbatore";
const EFFECTIVE = "4 Dec 2026";
const DURATION = "Event Term";

const CSC_RESPONSIBILITIES =
  "Hosting the event page and ticketing on the CSC Circle Logic Intelligence Technologies Platform Checkout, issuing QR entry passes, " +
  "registration and attendee communication (email and WhatsApp), on-ground QR check-in, " +
  "co-branded digital promotion, maintaining the event ledger and issuing the final financial report with supporting receipts.";

const FINANCIAL_TERMS =
  "Entry fee is INR 799 per attendee, food included, collected only through the CSC Circle Logic Intelligence Technologies Platform Checkout. " +
  "Net event revenue (ticket receipts less payment-gateway charges and approved event expenses) is shared equally, one-third (33.3%) each, " +
  "between Coimbatore Startup Community, Rotaract Club of Coimbatore Texcity and She Builds Coimbatore. " +
  "Every expense must be supported by a receipt (PDF or clear photo) shared with CSC; expenses without a receipt are not reimbursable. " +
  "Within seven (7) business days after the event, CSC shall email both partners a final financial report showing ticket receipts, gateway charges, " +
  "itemised expenses with receipts, the balance and each organisation's share, and shall settle the shares within the same period. " +
  "No party may commit another party to expenses beyond the approved budget without written consent. " +
  "Receipts and invoices are issued through Logic Intelligence Technologies, technology partner to CSC (Udyam registration UDYAM-TN-03-0345274), " +
  "which is not registered for GST; no GST is charged or shown.";

const DELIVERY_CLAUSE =
  " Each party shall complete the tasks assigned to it in the agreed event plan; a task assigned to a party shall not be reassigned, " +
  "reduced or withdrawn without prior written consent of the other parties.";

const PARTNERS = [
  {
    key: "she-builds",
    recipientName: "Janani",
    recipientEmail: "infozouse@gmail.com",
    recipientRole: "Founder",
    recipientOrg: "She Builds Coimbatore",
    logo: "public/brand/partners/she-builds-coimbatore.png",
    logoFit: "cover",
    partnerResponsibilities:
      "Mobilising and inviting women founders and entrepreneurs from the She Builds Coimbatore network, co-promoting the event on its own channels, " +
      "supporting on-ground hosting and attendee welcome, and coordinating its speakers, guests and community members." +
      DELIVERY_CLAUSE,
  },
  {
    key: "rotaract",
    recipientName: "Prabhajani",
    recipientEmail: "rotaractctbetexcity@gmail.com",
    recipientRole: "President",
    recipientOrg: "Rotaract Club of Coimbatore Texcity",
    logo: "public/brand/partners/rotaract-texcity.png",
    logoFit: "contain",
    partnerResponsibilities:
      "Co-promoting the event across Rotaract District 3206 and the club's own channels, mobilising club members and volunteers, " +
      "supporting venue coordination, food and hospitality arrangements and on-ground volunteer support on the event day." +
      DELIVERY_CLAUSE,
  },
];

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

async function circleLogo(file, fit) {
  const size = 400;
  const mask = Buffer.from(
    `<svg width="${size}" height="${size}"><circle cx="${size / 2}" cy="${size / 2}" r="${size / 2}" fill="#fff"/></svg>`,
  );
  return sharp(readFileSync(join(root, file)))
    .resize(size, size, { fit, background: "#000000" })
    .composite([{ input: mask, blend: "dest-in" }])
    .png()
    .toBuffer();
}

const meta = AGREEMENT_TYPE_META.event_collaboration;
const supabase = createClient(process.env.SUPABASE_URL ?? process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false },
});

const created = [];
for (const p of PARTNERS) {
  const { data: existing, error: existingError } = await supabase
    .from("digital_agreements")
    .select("id,reference_code,status,form_data")
    .eq("agreement_type", "event_collaboration")
    .eq("recipient_email", p.recipientEmail.toLowerCase())
    .neq("status", "voided");
  if (existingError) throw new Error(`lookup failed: ${existingError.message}`);
  const dupe = (existing ?? []).find((r) => r.form_data?.eventName === EVENT_NAME);
  if (dupe) {
    console.log(`SKIP  ${p.recipientOrg}: already exists (${dupe.reference_code}, ${dupe.status})`);
    continue;
  }

  const formData = {
    eventName: EVENT_NAME,
    eventDate: EVENT_DATE,
    eventVenue: EVENT_VENUE,
    cscResponsibilities: CSC_RESPONSIBILITIES,
    partnerResponsibilities: p.partnerResponsibilities,
    financialTerms: FINANCIAL_TERMS,
  };
  const sections = buildAgreementSections({
    agreementType: "event_collaboration",
    recipientName: p.recipientName,
    recipientRole: p.recipientRole,
    recipientOrg: p.recipientOrg,
    recipientEmail: p.recipientEmail,
    effectiveDate: EFFECTIVE,
    durationLabel: DURATION,
    formData,
  });
  const referenceCode = `CSC-AGR-${new Date().getFullYear()}-${randomBytes(3).toString("hex").toUpperCase()}`;
  const row = {
    reference_code: referenceCode,
    agreement_type: "event_collaboration",
    title: meta.defaultTitle,
    eyebrow: meta.defaultEyebrow,
    subtitle: meta.defaultSubtitle,
    recipient_name: p.recipientName,
    recipient_email: p.recipientEmail.toLowerCase(),
    recipient_role: p.recipientRole,
    recipient_org: p.recipientOrg,
    recipient_whatsapp: "",
    leadership_role: null,
    effective_date: EFFECTIVE,
    duration_label: DURATION,
    form_data: formData,
    sections,
    csc_signatory_name: "K. N. Reyash",
    csc_signatory_role: "Founder, Coimbatore Startup Community",
    signing_token: randomBytes(32).toString("hex"),
    status: "draft",
    expires_at: new Date(Date.now() + 30 * 86_400_000).toISOString(),
    document_hash: canonicalHash({
      referenceCode,
      agreementType: "event_collaboration",
      title: meta.defaultTitle,
      recipientEmail: p.recipientEmail,
      effectiveDate: EFFECTIVE,
      sections,
    }),
    created_by: null,
  };

  console.log(`${APPLY ? "CREATE" : "WOULD CREATE"}  ${p.recipientOrg}  <${p.recipientEmail}>  ${referenceCode}  (${sections.length} sections, status=draft)`);
  if (!APPLY) continue;

  const { data, error } = await supabase.from("digital_agreements").insert(row).select("id,reference_code").single();
  if (error || !data) throw new Error(`insert failed for ${p.recipientOrg}: ${error?.message}`);

  const storagePath = `${data.id}/partner-logo.png`;
  const png = await circleLogo(p.logo, p.logoFit);
  const { error: upErr } = await supabase.storage.from("agreement-assets").upload(storagePath, png, { contentType: "image/png", upsert: true });
  if (upErr) throw new Error(`logo upload failed for ${p.recipientOrg}: ${upErr.message}`);
  const { error: patchErr } = await supabase.from("digital_agreements").update({ partner_logo_path: storagePath }).eq("id", data.id);
  if (patchErr) throw new Error(`logo link failed for ${p.recipientOrg}: ${patchErr.message}`);
  created.push({ ...data, org: p.recipientOrg });
}

if (APPLY) {
  console.log(`\nDone. ${created.length} draft(s) created. Nothing was sent.`);
  for (const c of created) console.log(`  /admin/agreements/${c.id}   ${c.reference_code}   ${c.org}`);
} else {
  console.log("\nDry run only. Re-run with --apply to create the drafts.");
}
