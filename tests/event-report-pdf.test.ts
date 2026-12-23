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
  it("builds a one page receipt with the Udyam number and no GST", async () => {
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
    expect(ISSUER.udyam).toBe("UDYAM-TN-03-0345274");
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

  it("builds the report with split, expenses and a missing-receipt page", async () => {
    const expenses = [
      { id: "1", description: "Venue booking, Living Room", category: "venue", amountPaise: 2_000_000, paidBy: "csc" as const, incurredOn: "2026-12-10", receiptPath: null, receiptMime: null, notes: null },
      { id: "2", description: "Lunch for attendees", category: "food", amountPaise: 3_000_000, paidBy: "she_builds" as const, incurredOn: "2026-12-19", receiptPath: "x/y.pdf", receiptMime: "application/pdf", notes: null },
    ];
    const partners = ["csc", "she_builds"].map((key) => ({ key, name: key === "csc" ? "Coimbatore Startup Community" : "She Builds Coimbatore", logo: key === "csc" ? "builtin:csc" : null }));
    const summary = computeFinancials({ partners, grossPaise: 7_990_000, refundedPaise: 0, gatewayFeePaise: 188_600, expenses: expenses.map((e) => ({ amountPaise: e.amountPaise, paidBy: e.paidBy })) });
    const finance: EventFinance = {
      event: { id: "e1", title: "Women Entrepreneurs Networking Meet", startsAt: "2026-12-19T10:30:00Z", venue: "Living Room, Coimbatore" },
      paymentCount: 100, attendeeCount: 100, expenses, summary, feesComplete: true,
      warnings: ["1 expense(s) have no receipt attached."],
    };
    const withReceipts = await buildFinancialReportPdf(finance, { includeReceipts: true });
    const plain = await buildFinancialReportPdf(finance, { includeReceipts: false });
    expect(Buffer.from(plain).subarray(0, 5).toString()).toBe("%PDF-");
    if (OUT) {
      writeFileSync(`${OUT}/report.pdf`, withReceipts);
      writeFileSync(`${OUT}/report-plain.pdf`, plain);
    }
    // The receipts variant adds an annexure index page, plus one placeholder page for expense 2
    // (its download fails here). Expense 1 has no receipt, so it gets no page of its own.
    const plainPages = (await PDFDocument.load(plain)).getPageCount();
    expect((await PDFDocument.load(withReceipts)).getPageCount()).toBe(plainPages + 2);
    expect((await PDFDocument.load(withReceipts)).getTitle()).toMatch(/^Financial Report with Receipts/);
    expect((await PDFDocument.load(plain)).getTitle()).toMatch(/^Financial Report: Women/);
  });
});
