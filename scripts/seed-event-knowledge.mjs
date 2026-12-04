#!/usr/bin/env node
/**
 * Feeds the WhatsApp agent's knowledge table (csc_agent_knowledge_documents) with the
 * Women Entrepreneurs Networking Meet. Public tier (1), confirmed facts only.
 *
 *   node scripts/seed-event-knowledge.mjs            # dry run
 *   node scripts/seed-event-knowledge.mjs --apply    # upsert (idempotent on source + source_id)
 *
 * Reads SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY from .env.local (never printed).
 */
import { createHash } from "node:crypto";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createClient } from "@supabase/supabase-js";

process.loadEnvFile(join(dirname(fileURLToPath(import.meta.url)), "..", ".env.local"));
const APPLY = process.argv.includes("--apply");
const URL_ = "https://csc.logicintelligencetechnologies.in/events/women-entrepreneurs-networking-meet";

const docs = [
  {
    source_id: "event:women-networking-meet:overview",
    title: "Women Entrepreneurs Networking Meet: overview",
    slug: "women-entrepreneurs-networking-meet",
    content:
      "Women Entrepreneurs Networking Meet. Connect, Collaborate, Grow. An evening for women founders, entrepreneurs and changemakers to meet, share ideas and build together. " +
      "Organised by Coimbatore Startup Community (CSC), Rotaract Club of Coimbatore Texcity (Rotaract District 3206) and She Builds Coimbatore. " +
      `Register: ${URL_}. Tanglish: Women founders-ku networking meetup, CSC + Rotaract Texcity + She Builds serndhu nadathurom. Tamil: மகளிர் தொழில்முனைவோர் நெட்வொர்க்கிங் மீட்.`,
  },
  {
    source_id: "event:women-networking-meet:when-where",
    title: "Women Entrepreneurs Networking Meet: date, time and venue",
    slug: "women-entrepreneurs-networking-meet-venue",
    content:
      "Date: Saturday, 19 December 2026. Time: 4:00 PM to 7:00 PM IST (evening session). Venue: Living Room, Coimbatore. " +
      "The exact street address and map link have not been announced yet; check the event page or write to coimbatorestartupcommunity@gmail.com. " +
      "Tanglish: 19 December 2026 Saturday, maalai 4 mudhal 7 mani varai, Living Room, Coimbatore. Tamil: 19 டிசம்பர் 2026 சனிக்கிழமை, மாலை 4 முதல் 7 வரை, லிவிங் ரூம், கோயம்புத்தூர்.",
  },
  {
    source_id: "event:women-networking-meet:tickets",
    title: "Women Entrepreneurs Networking Meet: ticket price, food and how to register",
    slug: "women-entrepreneurs-networking-meet-tickets",
    content:
      "Entry fee: Rs 799 per attendee, food included. Pay online through Razorpay (UPI, cards, netbanking, wallets) on the event page; the QR entry pass is emailed after payment and is scanned at check-in. " +
      `Register at ${URL_}. Existing members can also reply BOOK on WhatsApp to receive a secure payment link. ` +
      "No GST is charged; receipts are issued through Logic Intelligence Technologies (Udyam registered). " +
      "Tanglish: Entry fee Rs 799, food included. Tamil: நுழைவுக் கட்டணம் ரூ 799, உணவு உட்பட.",
  },
  {
    source_id: "event:women-networking-meet:not-announced",
    title: "Women Entrepreneurs Networking Meet: details not announced yet",
    slug: "women-entrepreneurs-networking-meet-faq-unknown",
    content:
      "Not announced yet, do not guess: speakers, detailed agenda, exact street address, seating capacity, dress code, refund or cancellation policy, sponsor list. " +
      "For these, tell the person it has not been announced yet and share coimbatorestartupcommunity@gmail.com or hello@logicintelligencetechnologies.in.",
  },
];

const rows = docs.map((d) => ({
  source: "admin",
  category: "events",
  tier: 1,
  is_published: true,
  metadata: { event: "women-entrepreneurs-networking-meet", date: "2026-12-19", fee_inr: 799 },
  checksum: createHash("sha256").update(d.content).digest("hex"),
  ...d,
}));

for (const r of rows) console.log(`${APPLY ? "UPSERT" : "WOULD UPSERT"}  ${r.source_id}  (${r.content.length} chars)`);
if (!APPLY) {
  console.log("\nDry run only. Re-run with --apply.");
  process.exit(0);
}

const sb = createClient(process.env.SUPABASE_URL ?? process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const { error } = await sb.from("csc_agent_knowledge_documents").upsert(rows, { onConflict: "source,source_id" });
if (error) throw new Error(`upsert failed: ${error.message}`);
console.log(`\nDone. ${rows.length} knowledge documents upserted.`);
