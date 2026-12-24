import "server-only";
import sharp from "sharp";
import { buildFinancialReportPdf, buildInvoicePdf, buildReceiptPdf, type EventFinance, type ExpenseRow, type PaymentRow } from "@/lib/finance/event-report";
import { calculatePlatformFeePaise, computeFinancials, CSC_PARTNER, type Partner } from "@/lib/finance/event-finance";

/**
 * Sample payment documents for the admin "preview" buttons.
 *
 * Everything here is made-up data: no database row is read or written and nothing is sent to anyone. The
 * receipt is the payer receipt exactly as customers get it; the two reports show the final financial report
 * layout, with and without the payment details and expense receipts.
 */
import { SAMPLE_KINDS, type SampleKind } from "@/lib/finance/sample-documents-meta";
export { SAMPLE_KINDS, type SampleKind };

export function isSampleKind(value: string): value is SampleKind {
  return (SAMPLE_KINDS as readonly string[]).includes(value);
}

const EVENT_TITLE = "Women Entrepreneurs Networking Meet";
const EVENT_STARTS = "2026-12-19T10:30:00Z";
const VENUE = "Living Room, Coimbatore";

function sampleBilling() {
  return {
    orderReference: "CSC-ORD-SAMPLE0001",
    eventTitle: EVENT_TITLE,
    eventStartsAt: EVENT_STARTS,
    venue: VENUE,
    payerName: "Sample Attendee",
    payerEmail: "sample.attendee@example.com",
    payerWhatsapp: "+919876543210",
    payerOrganization: "Sample Startup Pvt Ltd",
    attendeeCount: 2,
    amountPaise: 159_800,
    paymentMethod: "upi",
    gatewayPaymentId: "5114910000000001",
    paidAt: new Date().toISOString(),
  };
}

export async function buildSampleReceipt(): Promise<Uint8Array> {
  return buildReceiptPdf(sampleBilling());
}

export async function buildSampleInvoice(): Promise<Uint8Array> {
  return buildInvoicePdf(sampleBilling());
}

const SAMPLE_PARTNERS: Partner[] = [
  CSC_PARTNER,
  { key: "rotaract_texcity", name: "Rotaract Club of Coimbatore Texcity", logo: "builtin:rotaract-texcity" },
  { key: "she_builds", name: "She Builds Coimbatore", logo: "builtin:she-builds-coimbatore" },
];

const TICKET_PAISE = 79_900;
/** Tickets per payment: most people book for themselves, some for a team. */
const SAMPLE_BOOKINGS = [1, 1, 2, 1, 1, 1, 4, 1, 1, 1, 1, 3, 1, 1, 1, 1, 2, 1, 1, 1, 1, 1, 1, 1];

function samplePayments(): PaymentRow[] {
  let person = 0;
  return SAMPLE_BOOKINGS.map((tickets, i) => ({
    orderReference: `CSC-ORD-SAMPLE${String(i + 1).padStart(6, "0")}`,
    attendees: Array.from({ length: tickets }, () => {
      person += 1;
      return { name: `Sample Attendee ${person}`, email: `sample.attendee${person}@example.com`, phone: "+919876543210", organization: `Sample Startup ${i + 1}` };
    }),
    amountPaise: tickets * TICKET_PAISE,
    refundedPaise: 0,
    paidAt: new Date(Date.UTC(2026, 11, 5 + Math.floor(i / 3), 4 + (i % 10), 15)).toISOString(),
  }));
}

function sampleFinance(): EventFinance {
  const base = { receiptMime: null, receiptPath: null, notes: null };
  const expenses: ExpenseRow[] = [
    { ...base, id: "s1", description: "Venue booking", category: "venue", amountPaise: 500_000, paidBy: "csc", fundingSource: "event_collections", incurredOn: "2026-12-10", receiptPath: "sample-1", receiptMime: "image/png" },
    { ...base, id: "s2", description: "Welcome hampers", category: "hampers", amountPaise: 350_000, paidBy: "she_builds", fundingSource: "out_of_pocket_advance", incurredOn: "2026-12-15", receiptPath: "sample-3", receiptMime: "image/png" },
    { ...base, id: "s3", description: "Printed banners and badges", category: "printing", amountPaise: 150_000, paidBy: "csc", fundingSource: "event_collections", incurredOn: "2026-12-17" },
    { ...base, id: "s4", description: "Lunch and refreshments", category: "food", amountPaise: 750_000, paidBy: "csc", fundingSource: "event_collections", incurredOn: "2026-12-19", receiptPath: "sample-2", receiptMime: "application/pdf" },
    { ...base, id: "s5", description: "She Builds Coimbatore team food adjustment", category: "food", amountPaise: 120_000, paidBy: "she_builds", entryType: "adjustment", incurredOn: "2026-12-19", notes: "4 team members × ₹300.00" },
  ];
  const payments = samplePayments();
  const amounts = payments.map((p) => p.amountPaise);
  return {
    event: { id: "sample0000", title: EVENT_TITLE, startsAt: EVENT_STARTS, venue: VENUE },
    paymentCount: payments.length,
    attendeeCount: payments.reduce((sum, p) => sum + p.attendees.length, 0),
    payments,
    expenses,
    summary: computeFinancials({
      grossPaise: amounts.reduce((sum, amount) => sum + amount, 0),
      refundedPaise: 0,
      gatewayFeePaise: calculatePlatformFeePaise(amounts),
      pgTaxPaise: 11_070,
      partners: SAMPLE_PARTNERS,
      reimbursedPartners: ["she_builds"],
      expenses,
    }),
    feesComplete: true,
    warnings: [],
    sample: true,
  };
}

/** A plain stand-in "scanned bill" so the attached-receipt pages can be previewed. */
async function sampleBillPng(): Promise<Uint8Array> {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="720" height="960"><rect width="720" height="960" fill="#ffffff"/><rect x="40" y="40" width="640" height="880" fill="none" stroke="#9aa7b5" stroke-width="2"/><text x="70" y="110" font-family="Arial, sans-serif" font-size="34" fill="#121826">SAMPLE BILL</text><rect x="70" y="150" width="580" height="2" fill="#cfd8e3"/>${[0, 1, 2, 3, 4, 5].map((i) => `<rect x="70" y="${200 + i * 60}" width="${420 - i * 20}" height="14" fill="#dfe7ef"/><rect x="540" y="${200 + i * 60}" width="110" height="14" fill="#dfe7ef"/>`).join("")}<text x="70" y="860" font-family="Arial, sans-serif" font-size="24" fill="#52677c">Preview only. Not a real receipt.</text></svg>`;
  return new Uint8Array(await sharp(Buffer.from(svg)).png().toBuffer());
}

export async function buildSampleReport(includeReceipts: boolean): Promise<Uint8Array> {
  const finance = sampleFinance();
  if (!includeReceipts) return buildFinancialReportPdf(finance, { includeReceipts: false });
  const bill = await sampleBillPng();
  const payerReceipt = await buildSampleReceipt();
  return buildFinancialReportPdf(finance, {
    includeReceipts: true,
    receiptSource: async (expense) => ({
      bytes: expense.receiptMime === "application/pdf" ? payerReceipt : bill,
      mime: expense.receiptMime,
    }),
  });
}

export async function buildSampleDocument(kind: SampleKind): Promise<Uint8Array> {
  if (kind === "receipt") return buildSampleReceipt();
  if (kind === "invoice") return buildSampleInvoice();
  return buildSampleReport(kind === "report-receipts");
}
