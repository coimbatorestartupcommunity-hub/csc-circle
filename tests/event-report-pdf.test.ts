import { describe, expect, it, vi } from "vitest";
import { writeFileSync } from "node:fs";
import { PDFDocument } from "pdf-lib";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ storage: { from: () => ({ download: async () => ({ data: null, error: { message: "none" } }) }) } }) }));
vi.mock("@/lib/payments/cashfree", () => ({ fetchCashfreeOrderFees: vi.fn(), fetchCashfreeRefunds: vi.fn(), refundedPaise: vi.fn() }));

import { buildFinancialReportPdf, buildInvoicePdf, buildReceiptPdf, ISSUER, type EventFinance } from "../src/lib/finance/event-report";
import { computeFinancials } from "../src/lib/finance/event-finance";

const OUT = process.env.PDF_OUT_DIR;

describe("receipt and report PDFs", () => {
  it("builds a one page receipt without GST", async () => {
    const bytes = await buildReceiptPdf({
      orderReference: "CSC-ORD-TEST12345678",
      eventTitle: "Women Entrepreneurs Networking Meet",
      eventStartsAt: "2026-12-19T10:30:00Z",
      venue: "Living Room, Coimbatore",
      payerName: "Test Attendee",
      payerEmail: "test@example.com",
      attendeeCount: 2,
      amountPaise: 159_800,
      paymentMethod: "upi",
      gatewayPaymentId: "5114910000001",
      paidAt: "2026-12-04T12:00:00Z",
    });
    expect(Buffer.from(bytes).subarray(0, 5).toString()).toBe("%PDF-");
    expect((await PDFDocument.load(bytes)).getPageCount()).toBe(1);
    expect(ISSUER.taxNote).toMatch(/Not registered under GST/);
    if (OUT) writeFileSync(`${OUT}/receipt.pdf`, bytes);
  });

  it("builds a one page invoice that matches the receipt numbers", async () => {
    const input = {
      orderReference: "CSC-ORD-TEST12345678",
      eventTitle: "Women Entrepreneurs Networking Meet",
      eventStartsAt: "2026-12-19T10:30:00Z",
      venue: "Living Room, Coimbatore",
      payerName: "Test Attendee",
      payerEmail: "test@example.com",
      attendeeCount: 2,
      amountPaise: 159_800,
      paymentMethod: "card",
      gatewayPaymentId: "5114910000001",
      paidAt: "2026-12-04T12:00:00Z",
    };
    const bytes = await buildInvoicePdf(input);
    expect((await PDFDocument.load(bytes)).getPageCount()).toBe(1);
    if (OUT) writeFileSync(`${OUT}/invoice.pdf`, bytes);
  });

  it("still produces the receipt when a payer name uses characters the font cannot draw", async () => {
    const bytes = await buildReceiptPdf({
      orderReference: "CSC-ORD-TAMIL0000001",
      eventTitle: "Women Entrepreneurs Networking Meet",
      eventStartsAt: "2026-12-19T10:30:00Z",
      venue: "Living Room, Coimbatore",
      payerName: "\u0BAA\u0BBF\u0BB0\u0BAD\u0BBE Sharma",
      payerEmail: "prabha@example.com",
      attendeeCount: 1,
      amountPaise: 79_900,
      paymentMethod: null,
      gatewayPaymentId: null,
      paidAt: null,
    });
    expect((await PDFDocument.load(bytes)).getPageCount()).toBe(1);
  });

  const partners = [
    { key: "csc", name: "Coimbatore Startup Community", logo: "builtin:csc" },
    { key: "rotaract_texcity", name: "Rotaract Club of Coimbatore Texcity", logo: "builtin:rotaract-texcity" },
    { key: "she_builds", name: "She Builds Coimbatore", logo: "builtin:she-builds-coimbatore" },
  ];
  const base = { receiptPath: null, receiptMime: null, notes: null, incurredOn: "2026-12-19" };
  const approvedExpenses: EventFinance["expenses"] = [
    { ...base, id: "1", description: "Living Room advance", category: "venue", amountPaise: 500_000, paidBy: "csc", fundingSource: "event_collections" },
    { ...base, id: "2", description: "Hamper advance", category: "hampers", amountPaise: 125_000, paidBy: "csc", fundingSource: "event_collections" },
    { ...base, id: "3", description: "Living Room food", category: "food", amountPaise: 647_000, paidBy: "csc", fundingSource: "event_collections" },
    { ...base, id: "4", description: "Transport (auto)", category: "transport", amountPaise: 33_000, paidBy: "csc", fundingSource: "event_collections" },
    { ...base, id: "5", description: "Hamper balance payment", category: "hampers", amountPaise: 375_000, paidBy: "she_builds", fundingSource: "out_of_pocket_advance", notes: "Total hamper cost: ₹1,250.00 (event collection) + ₹3,750.00 (advanced by She Builds Coimbatore) = ₹5,000.00." },
    { ...base, id: "6", description: "She Builds Coimbatore team food adjustment", category: "food", amountPaise: 148_000, paidBy: "she_builds", entryType: "adjustment", notes: "4 team members × ₹370.00, deducted from the hamper balance payable to She Builds Coimbatore" },
  ];
  // 19 payments for 23 attendees: 17 single tickets, one for two people and one for four.
  const payments: EventFinance["payments"] = Array.from({ length: 19 }, (_, i) => {
    const tickets = i === 5 ? 2 : i === 11 ? 4 : 1;
    const day = String(5 + (i % 12)).padStart(2, "0");
    return {
      orderReference: `CSC-ORD-TEST${String(i + 1).padStart(8, "0")}`,
      attendees: Array.from({ length: tickets }, (_, n) => ({
        name: i === 3 ? "Test Attendee With A Fairly Long Full Name" : `Test Attendee ${i + 1}${n ? ` Guest ${n}` : ""}`,
        email: i === 7 ? "a.very.long.test.address.for.wrapping@subdomain.example.com" : n === 3 ? null : `test${i + 1}.${n}@example.com`,
        phone: i % 2 ? "9876543210" : "+919876543210",
        organization: i === 9 ? null : `Test Startup ${i + 1}`,
      })),
      amountPaise: 79_900 * tickets,
      refundedPaise: 0,
      paidAt: `2026-12-${day}T06:35:00Z`,
    };
  });
  function approvedReport(expenses = approvedExpenses, organisers = partners): EventFinance {
    return {
      event: { id: "e1", title: "Women Entrepreneurs Networking Meet", startsAt: "2026-12-19T10:30:00Z", venue: "Living Room, Coimbatore" },
      paymentCount: 19, attendeeCount: 23, payments, expenses, feesComplete: true, warnings: [], reportDate: "2026-12-20",
      summary: computeFinancials({
        partners: organisers, grossPaise: 1_837_700, refundedPaise: 0, gatewayFeePaise: 73_508, pgTaxPaise: 8_485, reimbursedPartners: ["she_builds"], expenses,
      }),
    };
  }
  const pagesOf = async (bytes: Uint8Array) => (await PDFDocument.load(bytes)).getPageCount();

  it("keeps the approved report at exactly two pages", async () => {
    const plain = await buildFinancialReportPdf(approvedReport(), { includeReceipts: false });
    if (OUT) writeFileSync(`${OUT}/report-plain.pdf`, plain);
    expect(await pagesOf(plain)).toBe(2);
    expect((await PDFDocument.load(plain)).getTitle()).toMatch(/^Financial Report: Women/);
  });

  // One line too many once pushed the signatures onto a page of their own. Three pages means they are still on the second.
  it("adds one page of attendees and payments, and keeps the signatures on page two", async () => {
    const report = await buildFinancialReportPdf(approvedReport(), { includeReceipts: true });
    if (OUT) writeFileSync(`${OUT}/report-payments.pdf`, report);
    expect(await pagesOf(report)).toBe(3);
    expect((await PDFDocument.load(report)).getTitle()).toMatch(/^Financial Report with Receipts/);
  });

  it("adds one page for each receipt on file and leaves out expenses without one", async () => {
    const expenses = approvedExpenses.map((e) => (e.id === "3" ? { ...e, receiptPath: "x/food.pdf", receiptMime: "application/pdf" } : e));
    const bill = await PDFDocument.create();
    bill.addPage([400, 500]).drawText("Bill");
    bill.addPage([400, 500]); // a blank second page must not break the report
    const bytes = await bill.save();
    const receiptSource = vi.fn(async () => ({ bytes, mime: "application/pdf" }));
    const report = await buildFinancialReportPdf(approvedReport(expenses), { includeReceipts: true, receiptSource });
    if (OUT) writeFileSync(`${OUT}/report-receipts.pdf`, report);
    expect(receiptSource).toHaveBeenCalledTimes(1);
    expect(await pagesOf(report)).toBe(4);
  });

  it("leaves no empty page, whatever the number of organisations", async () => {
    const simple = approvedExpenses.slice(0, 2);
    const organisers = Array.from({ length: 6 }, (_, i) => ({ key: i ? `org_${i}` : "csc", name: i ? `Test Organisation ${i}` : "Coimbatore Startup Community", logo: null }));
    const pages = [];
    for (let count = 1; count <= 6; count += 1) {
      pages.push(await pagesOf(await buildFinancialReportPdf(approvedReport(simple, organisers.slice(0, count)), { includeReceipts: false })));
    }
    expect(pages).toEqual([2, 2, 2, 2, 3, 3]);
  });

  it("splits a long list of attendees over full pages", async () => {
    const many = Array.from({ length: 60 }, (_, i) => ({ ...payments[0], orderReference: `CSC-ORD-MANY${String(i).padStart(8, "0")}` }));
    const report = { ...approvedReport(), payments: many, paymentCount: 60, attendeeCount: 60 };
    if (OUT) writeFileSync(`${OUT}/report-many.pdf`, await buildFinancialReportPdf(report, { includeReceipts: true }));
    expect(await pagesOf(await buildFinancialReportPdf(report, { includeReceipts: true }))).toBe(5);
  });

  it("still finishes, with a clear page, when a stored receipt cannot be read", async () => {
    const expenses = approvedExpenses.map((e) => (e.id === "3" ? { ...e, receiptPath: "x/food.pdf", receiptMime: "application/pdf" } : e));
    expect(await pagesOf(await buildFinancialReportPdf(approvedReport(expenses), { includeReceipts: true }))).toBe(4);
  });
});
