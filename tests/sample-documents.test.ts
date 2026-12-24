import { describe, expect, it, vi } from "vitest";
import { writeFileSync } from "node:fs";
import { PDFDocument } from "pdf-lib";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => {
    throw new Error("sample documents must not touch the database or storage");
  },
}));
vi.mock("@/lib/payments/cashfree", () => ({ fetchCashfreeOrderFees: vi.fn(), fetchCashfreeRefunds: vi.fn(), refundedPaise: vi.fn() }));

import { buildSampleDocument, isSampleKind } from "../src/lib/finance/sample-documents";
import { SAMPLE_KINDS } from "../src/lib/finance/sample-documents-meta";

const OUT = process.env.PDF_OUT_DIR;

describe("admin sample documents", () => {
  it("accepts only the known kinds", () => {
    expect(SAMPLE_KINDS).toEqual(["receipt", "invoice", "report", "report-receipts"]);
    expect(isSampleKind("receipt")).toBe(true);
    expect(isSampleKind("../etc/passwd")).toBe(false);
    expect(isSampleKind("")).toBe(false);
  });

  it("builds every sample without reading the database or storage", async () => {
    const pages: Record<string, number> = {};
    for (const kind of SAMPLE_KINDS) {
      const bytes = await buildSampleDocument(kind);
      expect(Buffer.from(bytes).subarray(0, 5).toString()).toBe("%PDF-");
      pages[kind] = (await PDFDocument.load(bytes)).getPageCount();
      if (OUT) writeFileSync(`${OUT}/sample-${kind}.pdf`, bytes);
    }
    expect(pages.receipt).toBe(1);
    expect(pages.invoice).toBe(1);
    // The receipts variant adds two pages with all 31 sample attendees and one page per attached receipt (3 of the 4 expenses; an adjustment has no receipt).
    expect(pages["report-receipts"]).toBe(pages.report + 2 + 3);
  }, 60_000);
});
