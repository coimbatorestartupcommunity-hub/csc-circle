import { describe, expect, it } from "vitest";
import {
  computeFinancials,
  formatRupees,
  parseRupeesToPaise,
  splitEqually,
  calculatePlatformFeePaise,
} from "../src/lib/finance/event-finance";

const PARTNER_KEYS = ["csc", "rotaract_texcity", "she_builds"] as const;
const PARTNERS = PARTNER_KEYS.map((key) => ({ key, name: key, logo: null }));

describe("mandatory platform fee", () => {
  it("takes 4.0% of every payment exactly in paise", () => {
    expect(calculatePlatformFeePaise([])).toBe(0);
    expect(calculatePlatformFeePaise([79_900])).toBe(3_196);
    expect(calculatePlatformFeePaise([159_800, 79_900, 79_900])).toBe(12_784);
  });

  it("follows what was paid, not the ticket price set today", () => {
    // Two tickets sold at Rs 799 and one at Rs 999 after a price change.
    expect(calculatePlatformFeePaise([79_900, 79_900, 99_900])).toBe(3_196 + 3_196 + 3_996);
  });
});

describe("splitEqually", () => {
  it("always sums exactly to the total, leftover paise go to the first recipients", () => {
    expect(splitEqually(100, PARTNER_KEYS)).toEqual({ csc: 34, rotaract_texcity: 33, she_builds: 33 });
    expect(splitEqually(101, PARTNER_KEYS)).toEqual({ csc: 34, rotaract_texcity: 34, she_builds: 33 });
    expect(splitEqually(99, PARTNER_KEYS)).toEqual({ csc: 33, rotaract_texcity: 33, she_builds: 33 });
    for (let total = -500; total <= 500; total += 7) {
      const parts = Object.values(splitEqually(total, PARTNER_KEYS));
      expect(parts.reduce((a, b) => a + b, 0)).toBe(total);
    }
  });

  it("splits a loss symmetrically", () => {
    expect(splitEqually(-100, PARTNER_KEYS)).toEqual({ csc: -34, rotaract_texcity: -33, she_builds: -33 });
  });

  it("rejects fractional paise", () => {
    expect(() => splitEqually(10.5, PARTNER_KEYS)).toThrow();
  });
});

describe("computeFinancials", () => {
  it("splits net revenue three ways and reimburses advanced expenses", () => {
    // 100 tickets at Rs 799 = Rs 79,900; gateway fee Rs 1,886.00; expenses: venue 20,000 by CSC, food 30,000 by She Builds
    const s = computeFinancials({
      partners: PARTNERS,
      grossPaise: 7_990_000,
      refundedPaise: 0,
      gatewayFeePaise: 188_600,
      expenses: [
        { amountPaise: 2_000_000, paidBy: "csc" },
        { amountPaise: 3_000_000, paidBy: "she_builds" },
      ],
    });
    expect(s.collectedPaise).toBe(7_990_000);
    expect(s.expensesPaise).toBe(5_000_000);
    expect(s.netPaise).toBe(7_990_000 - 188_600 - 5_000_000); // 2,801,400
    const share = s.partners.map((p) => p.sharePaise);
    expect(share.reduce((a, b) => a + b, 0)).toBe(s.netPaise);
    expect(Math.max(...share) - Math.min(...share)).toBeLessThanOrEqual(1);
    const byKey = Object.fromEntries(s.partners.map((p) => [p.key, p]));
    expect(byKey.csc.payoutPaise).toBe(byKey.csc.sharePaise + 2_000_000);
    expect(byKey.she_builds.payoutPaise).toBe(byKey.she_builds.sharePaise + 3_000_000);
    expect(byKey.rotaract_texcity.payoutPaise).toBe(byKey.rotaract_texcity.sharePaise);
  });

  it("keeps the cash invariant: nothing created or lost", () => {
    const s = computeFinancials({
      partners: PARTNERS,
      grossPaise: 7_990_000 + 79_900,
      refundedPaise: 79_900,
      gatewayFeePaise: 190_001,
      expenses: [
        { amountPaise: 123_457, paidBy: "csc" },
        { amountPaise: 99_999, paidBy: "other" },
        { amountPaise: 1, paidBy: "rotaract_texcity" },
      ],
    });
    expect(s.unallocatedPaise).toBe(0);
    expect(s.expensesPaidByOtherPaise).toBe(99_999);
  });

  it("produces a negative share (a loss) when expenses exceed income", () => {
    const s = computeFinancials({
      partners: PARTNERS,
      grossPaise: 100_000,
      refundedPaise: 0,
      gatewayFeePaise: 2_000,
      expenses: [{ amountPaise: 300_000, paidBy: "csc" }],
    });
    expect(s.netPaise).toBe(-202_000);
    expect(s.interimDeficit).toBe(true);
    expect(s.partners.reduce((a, p) => a + p.sharePaise, 0)).toBe(0);
    expect(s.unallocatedPaise).toBe(0);
  });

  it("separates pool disbursements from reimbursable advances", () => {
    const s = computeFinancials({
      partners: PARTNERS,
      grossPaise: 319_600,
      refundedPaise: 0,
      gatewayFeePaise: 12_784,
      packagePaise: 49_900,
      expenses: [
        { amountPaise: 500_000, paidBy: "csc", fundingSource: "event_collections" },
        { amountPaise: 125_000, paidBy: "she_builds", fundingSource: "out_of_pocket_advance" },
      ],
    });
    expect(s.directDisbursementPaise).toBe(500_000);
    expect(s.reimbursableAdvancePaise).toBe(125_000);
    expect(s.interimDeficit).toBe(true);
    expect(s.partners.find((p) => p.key === "she_builds")?.advancedPaise).toBe(125_000);
  });

  it("reproduces the approved report: gateway taxes, an adjustment and a paid reimbursement", () => {
    const input = {
      partners: PARTNERS,
      grossPaise: 1_837_700,
      refundedPaise: 0,
      gatewayFeePaise: calculatePlatformFeePaise(Array(23).fill(79_900)),
      pgTaxPaise: 8_485,
      expenses: [
        { amountPaise: 500_000, paidBy: "csc", fundingSource: "event_collections" as const },
        { amountPaise: 125_000, paidBy: "csc", fundingSource: "event_collections" as const },
        { amountPaise: 647_000, paidBy: "csc", fundingSource: "event_collections" as const },
        { amountPaise: 33_000, paidBy: "csc", fundingSource: "event_collections" as const },
        { amountPaise: 375_000, paidBy: "she_builds", fundingSource: "out_of_pocket_advance" as const },
        { amountPaise: 148_000, paidBy: "she_builds", entryType: "adjustment" as const },
      ],
    };
    const s = computeFinancials({ ...input, reimbursedPartners: ["she_builds"] });
    expect(s.expensesPaise).toBe(1_680_000);
    expect(s.netExpensesPaise).toBe(1_532_000);
    expect(s.deductionsPaise).toBe(1_613_993);
    expect(s.netPaise).toBe(223_707);
    expect(s.partners.map((p) => p.sharePaise)).toEqual([74_569, 74_569, 74_569]);
    expect(s.partners[2]).toMatchObject({ reimbursementPaise: 227_000, reimbursed: true, payoutPaise: 74_569 });
    expect(s.unallocatedPaise).toBe(0);
    // Before the reimbursement is paid, it is still part of what that partner is owed.
    expect(computeFinancials(input).partners[2].payoutPaise).toBe(74_569 + 227_000);
  });

  it("gives everything to CSC when an event has no other partner", () => {
    const s = computeFinancials({ grossPaise: 100_000, refundedPaise: 0, gatewayFeePaise: 4_000, expenses: [] });
    expect(s.partners).toHaveLength(1);
    expect(s.partners[0]).toMatchObject({ key: "csc", sharePaise: 96_000 });
  });

  it("refuses an adjustment that is not charged to a partner", () => {
    expect(() => computeFinancials({ grossPaise: 100, refundedPaise: 0, gatewayFeePaise: 0, expenses: [{ amountPaise: 5, paidBy: "other", entryType: "adjustment" }] })).toThrow();
  });

  it("rejects bad inputs", () => {
    expect(() => computeFinancials({ grossPaise: 100, refundedPaise: 200, gatewayFeePaise: 0, expenses: [] })).toThrow();
    expect(() => computeFinancials({ grossPaise: 100.5, refundedPaise: 0, gatewayFeePaise: 0, expenses: [] })).toThrow();
    expect(() => computeFinancials({ grossPaise: 100, refundedPaise: 0, gatewayFeePaise: 0, expenses: [{ amountPaise: -5, paidBy: "csc" }] })).toThrow();
  });
});

describe("rupee helpers", () => {
  it("formats paise with Indian digit grouping", () => {
    expect(formatRupees(7_990_000)).toBe("₹79,900.00");
    expect(formatRupees(79_900)).toBe("₹799.00");
    expect(formatRupees(5)).toBe("₹0.05");
    expect(formatRupees(-12_345_600)).toBe("-₹1,23,456.00");
  });

  it("parses typed amounts to paise", () => {
    expect(parseRupeesToPaise("1,250.50")).toBe(125_050);
    expect(parseRupeesToPaise("₹799")).toBe(79_900);
    expect(parseRupeesToPaise("10.5")).toBe(1_050);
    expect(parseRupeesToPaise("0")).toBeNull();
    expect(parseRupeesToPaise("abc")).toBeNull();
    expect(parseRupeesToPaise("12.345")).toBeNull();
    expect(parseRupeesToPaise("-5")).toBeNull();
  });
});
