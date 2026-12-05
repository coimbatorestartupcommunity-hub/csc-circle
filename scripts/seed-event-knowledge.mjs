#!/usr/bin/env node
/**
 * Feeds the WhatsApp agent's knowledge table (csc_agent_knowledge_documents) with the
 * Women Entrepreneurs Networking Meet. Public tier (1), confirmed facts only, English only.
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
      `Register: ${URL_}.`,
  },
  {
    source_id: "event:women-networking-meet:when-where",
    title: "Women Entrepreneurs Networking Meet: date, time and venue",
    slug: "women-entrepreneurs-networking-meet-venue",
    content:
      "Date: Saturday, 19 December 2026. Time: 4:00 PM to 7:00 PM IST (evening session). Venue: Living Room, Coimbatore. " +
      "The exact street address and map link have not been announced yet; check the event page or write to coimbatorestartupcommunity@gmail.com.",
  },
  {
    source_id: "event:women-networking-meet:tickets",
    title: "Women Entrepreneurs Networking Meet: ticket price, food and how to register",
    slug: "women-entrepreneurs-networking-meet-tickets",
    content:
      "Entry fee: Rs 799 per attendee, food included. Pay online through our secure checkout (UPI, cards, netbanking, wallets) on the event page; the QR entry pass is emailed after payment and is scanned at check-in. " +
      `Register at ${URL_}, or book by chatting with this WhatsApp agent (see the how-to-register document). ` +
      "No GST is charged; receipts are issued through Logic Intelligence Technologies (Udyam registered).",
  },
  {
    source_id: "event:women-networking-meet:how-to-register",
    title: "Women Entrepreneurs Networking Meet: how to register (website or WhatsApp chat)",
    slug: "women-entrepreneurs-networking-meet-how-to-register",
    content:
      `Two ways to register. 1) Website: open ${URL_}, fill in the details and pay online. ` +
      "2) WhatsApp chat: message this number in plain words, for example 'I want to register for the women's networking event'. The agent shows the event, the fee and the payment terms. " +
      "CSC members reply BOOK 2 CONFIRM (the number in the list may differ; use the number shown) and receive a secure payment link valid for 24 hours. " +
      "People who are not members reply with their name and email, for example: BOOK 2 CONFIRM Priya Sharma, priya@example.com. The agent then sends the payment link, and the entry pass and receipt are emailed to that address. " +
      "Replying CONFIRM means the person accepts the event registration and payment terms at https://csc.logicintelligencetechnologies.in/terms. " +
      "Each booking is for one attendee; for several attendees, use the website form or book once per attendee.",
  },
  {
    source_id: "event:women-networking-meet:payment-help",
    title: "Women Entrepreneurs Networking Meet: payment help",
    slug: "women-entrepreneurs-networking-meet-payment-help",
    content:
      "Payments are processed through the Logic Intelligence Technologies platform checkout (UPI, debit and credit cards, netbanking, wallets). Payment is confirmed automatically once it is verified; the person does not need to send a screenshot. " +
      "After a successful payment, the registration is confirmed, a QR entry pass and receipt are emailed, and a confirmation message is sent on WhatsApp. " +
      "If money was deducted but no confirmation arrives within 30 minutes, ask the person to check the spam folder, then write to coimbatorestartupcommunity@gmail.com with the payment reference and the name used for booking. A human will resolve it. " +
      "If a payment failed, the person can try again with the same link while it is valid, or book again on the website. A bank debit for a failed payment is reversed by the bank, usually within 5 to 7 working days. " +
      "Receipts are issued through Logic Intelligence Technologies (Udyam registered). No GST is charged. Never ask anyone to share card details, OTPs or passwords on WhatsApp.",
  },
  {
    source_id: "event:women-networking-meet:pass-and-checkin",
    title: "Women Entrepreneurs Networking Meet: entry pass, confirmation and reminders",
    slug: "women-entrepreneurs-networking-meet-pass-checkin",
    content:
      "Entry pass: after payment, a QR entry pass is emailed to the address used for booking. At the venue, the QR code is scanned at the entrance for check-in; showing it on a phone is enough. " +
      "Messages the attendee receives: a confirmation email with the QR pass, a WhatsApp confirmation with the event details and reference, and a reminder email and WhatsApp message shortly before the event. " +
      "CSC members can also open their pass any time on their profile page. If the pass email is missing, check spam or promotions folders, then write to coimbatorestartupcommunity@gmail.com with the booking reference. " +
      "Please arrive about 10 minutes early for a smooth check-in.",
  },
  {
    source_id: "event:women-networking-meet:not-announced",
    title: "Women Entrepreneurs Networking Meet: details not announced yet",
    slug: "women-entrepreneurs-networking-meet-faq-unknown",
    content:
      "Not announced yet, do not guess: speakers, detailed agenda, exact street address, seating capacity, dress code, refund or cancellation policy for attendees, sponsor list. " +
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
