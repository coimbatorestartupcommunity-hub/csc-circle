/**
 * Event finance: equal revenue split between the event's partners, and settlement maths.
 *
 * Everything is integer paise. No floating point touches money.
 *
 * Model (matches the signed-off financial report):
 *   collected       = captured ticket payments - refunds
 *   net expenses    = expenses - adjustments (amounts charged back to a partner)
 *   net             = collected - platform fee - gateway taxes - reporting package - net expenses
 *   share (each)    = net / number of partners, leftover paise handed out one each in a fixed order
 *   reimbursement   = expenses that partner advanced from its own pocket - adjustments charged to it
 *   payout (each)   = share + reimbursement, unless the reimbursement has been paid already
 *
 * Cash check (tested in tests/event-finance.test.ts): once the direct expenses, reimbursements and shares are
 * paid, nothing is left over.
 */
export interface Partner {
  key: string;
  name: string;
  /** "builtin:<file>" for a logo shipped with the site, or a path in the private receipts bucket. */
  logo: string | null;
}

export const CSC_PARTNER: Partner = { key: "csc", name: "Coimbatore Startup Community", logo: "builtin:csc" };
/** Used for an event whose partners have not been set: CSC on its own. */
export const DEFAULT_PARTNERS: readonly Partner[] = [CSC_PARTNER];
export const MAX_PARTNERS = 6;

export const EXPENSE_CATEGORIES = {
  venue: "Venue",
  food: "Food",
  hampers: "Hampers",
  decor: "Decor",
  printing: "Printing",
  marketing: "Marketing",
  equipment: "Equipment",
  speaker: "Speaker",
  transport: "Transport",
  other: "Other",
} as const;
export type ExpenseCategory = keyof typeof EXPENSE_CATEGORIES;

export type ExpenseFundingSource = "event_collections" | "out_of_pocket_advance";
export type EntryType = "expense" | "adjustment";

export interface ExpenseInput {
  amountPaise: number;
  /** A partner key, or "other" for someone outside the partners. */
  paidBy: string;
  fundingSource?: ExpenseFundingSource;
  entryType?: EntryType;
}

export interface FinancialInputs {
  grossPaise: number;
  refundedPaise: number;
  gatewayFeePaise: number;
  pgTaxPaise?: number;
  packagePaise?: number;
  partners?: readonly Partner[];
  /** Keys of partners whose reimbursement has already been paid. */
  reimbursedPartners?: readonly string[];
  expenses: ExpenseInput[];
}

export interface PartnerSettlement extends Partner {
  sharePaise: number;
  advancedPaise: number;
  adjustmentPaise: number;
  /** Advanced less adjustments. Negative means the partner owes the event. */
  reimbursementPaise: number;
  reimbursed: boolean;
  /** What is still to be paid to this partner. */
  payoutPaise: number;
}

export interface FinancialSummary {
  grossPaise: number;
  refundedPaise: number;
  collectedPaise: number;
  gatewayFeePaise: number;
  pgTaxPaise: number;
  packagePaise: number;
  /** Every expense before adjustments. */
  expensesPaise: number;
  adjustmentsPaise: number;
  netExpensesPaise: number;
  /** Fees, taxes, package and net expenses together. */
  deductionsPaise: number;
  expensesPaidByOtherPaise: number;
  directDisbursementPaise: number;
  reimbursableAdvancePaise: number;
  netPaise: number;
  surplusPaise: number;
  interimDeficit: boolean;
  partners: PartnerSettlement[];
  /** Cash that should be left in the collecting account once everyone is paid. Must be 0. */
  unallocatedPaise: number;
}

function assertPaise(label: string, value: number) {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new Error(`${label} must be a non-negative integer number of paise, got ${value}`);
  }
}

/**
 * Splits `totalPaise` across `keys` as evenly as possible. The leftover paise (always fewer
 * than keys.length) go one each to the first keys in order, so the parts always sum exactly
 * to the total. Handles a negative total (a loss) symmetrically.
 */
export function splitEqually<K extends string>(totalPaise: number, keys: readonly K[]): Record<K, number> {
  if (!Number.isSafeInteger(totalPaise)) throw new Error("total must be an integer number of paise");
  if (keys.length === 0) throw new Error("at least one recipient is required");
  const sign = totalPaise < 0 ? -1 : 1;
  const abs = Math.abs(totalPaise);
  const base = Math.floor(abs / keys.length);
  let remainder = abs - base * keys.length;
  const out = {} as Record<K, number>;
  for (const key of keys) {
    const extra = remainder > 0 ? 1 : 0;
    remainder -= extra;
    out[key] = sign * (base + extra);
  }
  return out;
}

export function calculatePercentageFeePaise(grossPaise: number, basisPoints: number): number {
  assertPaise("gross", grossPaise);
  if (!Number.isSafeInteger(basisPoints) || basisPoints < 0) {
    throw new Error("basis points must be a non-negative integer");
  }
  return Math.floor((grossPaise * basisPoints + 5_000) / 10_000);
}

export function calculateMandatoryPlatformFeePaise(
  ticketPricePaise: number,
  confirmedRegistrationCount: number,
): number {
  assertPaise("ticket price", ticketPricePaise);
  if (!Number.isSafeInteger(confirmedRegistrationCount) || confirmedRegistrationCount < 0) {
    throw new Error("confirmed registration count must be a non-negative integer");
  }
  return calculatePercentageFeePaise(ticketPricePaise, 400) * confirmedRegistrationCount;
}

export function computeFinancials(input: FinancialInputs): FinancialSummary {
  const pgTaxPaise = input.pgTaxPaise ?? 0;
  const packagePaise = input.packagePaise ?? 0;
  const partnerList = input.partners?.length ? input.partners : DEFAULT_PARTNERS;
  assertPaise("gross", input.grossPaise);
  assertPaise("refunded", input.refundedPaise);
  assertPaise("gateway fee", input.gatewayFeePaise);
  assertPaise("gateway taxes", pgTaxPaise);
  assertPaise("financial reporting package", packagePaise);
  if (input.refundedPaise > input.grossPaise) throw new Error("refunds cannot exceed gross receipts");
  if (packagePaise !== 0 && packagePaise !== 49_900) {
    throw new Error("financial reporting package must be 0 or 49900 paise");
  }
  input.expenses.forEach((e, i) => assertPaise(`expense #${i + 1}`, e.amountPaise));

  const advanced = new Map<string, number>();
  const adjusted = new Map<string, number>();
  const keys = new Set(partnerList.map((p) => p.key));
  let expensesPaise = 0;
  let adjustmentsPaise = 0;
  let directDisbursementPaise = 0;
  let reimbursableAdvancePaise = 0;
  let expensesPaidByOtherPaise = 0;
  for (const e of input.expenses) {
    if (e.entryType === "adjustment") {
      // Charging an adjustment to nobody would make money disappear, so it is refused.
      if (!keys.has(e.paidBy)) throw new Error("an adjustment must be charged to one of the event partners");
      adjustmentsPaise += e.amountPaise;
      adjusted.set(e.paidBy, (adjusted.get(e.paidBy) ?? 0) + e.amountPaise);
      continue;
    }
    expensesPaise += e.amountPaise;
    if (e.fundingSource === "event_collections") {
      directDisbursementPaise += e.amountPaise;
      continue;
    }
    reimbursableAdvancePaise += e.amountPaise;
    if (keys.has(e.paidBy)) advanced.set(e.paidBy, (advanced.get(e.paidBy) ?? 0) + e.amountPaise);
    else expensesPaidByOtherPaise += e.amountPaise;
  }

  const collectedPaise = input.grossPaise - input.refundedPaise;
  const netExpensesPaise = expensesPaise - adjustmentsPaise;
  const deductionsPaise = input.gatewayFeePaise + pgTaxPaise + packagePaise + netExpensesPaise;
  const netPaise = collectedPaise - deductionsPaise;
  const interimDeficit = netPaise < 0;
  const surplusPaise = Math.max(0, netPaise);
  const shares = splitEqually(surplusPaise, partnerList.map((p) => p.key));

  const partners: PartnerSettlement[] = partnerList.map((p) => {
    const advancedPaise = advanced.get(p.key) ?? 0;
    const adjustmentPaise = adjusted.get(p.key) ?? 0;
    const reimbursementPaise = advancedPaise - adjustmentPaise;
    const reimbursed = reimbursementPaise !== 0 && Boolean(input.reimbursedPartners?.includes(p.key));
    return {
      ...p,
      sharePaise: shares[p.key],
      advancedPaise,
      adjustmentPaise,
      reimbursementPaise,
      reimbursed,
      payoutPaise: shares[p.key] + (reimbursed ? 0 : reimbursementPaise),
    };
  });

  const settledPaise = partners.reduce((sum, p) => sum + p.sharePaise + p.reimbursementPaise, 0);
  return {
    grossPaise: input.grossPaise,
    refundedPaise: input.refundedPaise,
    collectedPaise,
    gatewayFeePaise: input.gatewayFeePaise,
    pgTaxPaise,
    packagePaise,
    expensesPaise,
    adjustmentsPaise,
    netExpensesPaise,
    deductionsPaise,
    expensesPaidByOtherPaise,
    directDisbursementPaise,
    reimbursableAdvancePaise,
    netPaise,
    surplusPaise,
    interimDeficit,
    partners,
    unallocatedPaise: interimDeficit
      ? 0
      : collectedPaise -
        input.gatewayFeePaise -
        pgTaxPaise -
        packagePaise -
        directDisbursementPaise -
        expensesPaidByOtherPaise -
        settledPaise,
  };
}

/** Formats paise as Indian-grouped rupees, e.g. 7990000 -> "₹79,900.00". */
export function formatRupees(paise: number): string {
  const sign = paise < 0 ? "-" : "";
  const abs = Math.abs(paise);
  const rupees = Math.floor(abs / 100);
  const fraction = String(abs % 100).padStart(2, "0");
  return `${sign}₹${rupees.toLocaleString("en-IN")}.${fraction}`;
}

/** Parses "1,250.50" / "1250" typed by an admin into paise. Returns null if invalid. */
export function parseRupeesToPaise(raw: string): number | null {
  const cleaned = raw.replace(/[₹,\s]/g, "");
  if (!/^\d{1,9}(\.\d{1,2})?$/.test(cleaned)) return null;
  const [rupees, fraction = ""] = cleaned.split(".");
  const paise = Number(rupees) * 100 + Number(fraction.padEnd(2, "0"));
  return Number.isSafeInteger(paise) && paise > 0 ? paise : null;
}
