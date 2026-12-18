/**
 * Event finance: equal three-way revenue split and settlement maths.
 *
 * Everything is integer paise. No floating point touches money.
 *
 * Model (matches the partner agreement):
 *   collected      = captured ticket payments - refunds
 *   net            = collected - gateway fees (fee + tax on fee) - approved expenses
 *   share (each)   = net / 3, leftover paise handed out one each in a fixed order
 *   payout (each)  = share + expenses that organisation advanced from its own pocket
 *
 * Cash check (the invariant tested in tests/event-finance.test.ts):
 *   sum(payouts) + expenses paid by "other" = collected - gateway fees
 */
export const PARTNER_KEYS = ["csc", "rotaract_texcity", "she_builds"] as const;
export type PartnerKey = (typeof PARTNER_KEYS)[number];
export type PaidBy = PartnerKey | "other";
export type ExpenseFundingSource = "event_collections" | "out_of_pocket_advance";

export const PARTNER_NAMES: Record<PartnerKey, string> = {
  csc: "Coimbatore Startup Community",
  rotaract_texcity: "Rotaract Club of Coimbatore Texcity",
  she_builds: "She Builds Coimbatore",
};

export interface ExpenseInput {
  amountPaise: number;
  paidBy: PaidBy;
  fundingSource?: ExpenseFundingSource;
}

export interface FinancialInputs {
  grossPaise: number;
  refundedPaise: number;
  gatewayFeePaise: number;
  packagePaise?: number;
  mandatoryFeeRateBasisPoints?: number;
  expenses: ExpenseInput[];
}

export interface PartnerSettlement {
  key: PartnerKey;
  name: string;
  sharePaise: number;
  advancedPaise: number;
  payoutPaise: number;
}

export interface FinancialSummary {
  grossPaise: number;
  refundedPaise: number;
  collectedPaise: number;
  gatewayFeePaise: number;
  expensesPaise: number;
  expensesPaidByOtherPaise: number;
  netPaise: number;
  packagePaise: number;
  directDisbursementPaise: number;
  reimbursableAdvancePaise: number;
  finalNetPaise: number;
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
  assertPaise("gross", input.grossPaise);
  assertPaise("refunded", input.refundedPaise);
  assertPaise("gateway fee", input.gatewayFeePaise);
  if (input.refundedPaise > input.grossPaise) throw new Error("refunds cannot exceed gross receipts");
  const packagePaise = input.packagePaise ?? 0;
  assertPaise("financial reporting package", packagePaise);
  if (packagePaise !== 0 && packagePaise !== 49_900) {
    throw new Error("financial reporting package must be 0 or 49900 paise");
  }
  input.expenses.forEach((e, i) => assertPaise(`expense #${i + 1}`, e.amountPaise));

  const collectedPaise = input.grossPaise - input.refundedPaise;
  const expensesPaise = input.expenses.reduce((sum, e) => sum + e.amountPaise, 0);
  const advanced: Record<PaidBy, number> = { csc: 0, rotaract_texcity: 0, she_builds: 0, other: 0 };
  let directDisbursementPaise = 0;
  let reimbursableAdvancePaise = 0;
  for (const e of input.expenses) {
    const source = e.fundingSource ?? "out_of_pocket_advance";
    if (source === "event_collections") {
      directDisbursementPaise += e.amountPaise;
    } else {
      reimbursableAdvancePaise += e.amountPaise;
      advanced[e.paidBy] += e.amountPaise;
    }
  }

  const finalNetPaise =
    collectedPaise -
    input.gatewayFeePaise -
    packagePaise -
    directDisbursementPaise -
    reimbursableAdvancePaise;
  const interimDeficit = finalNetPaise < 0;
  const surplusPaise = interimDeficit ? 0 : finalNetPaise;
  const shares = splitEqually(surplusPaise, PARTNER_KEYS);

  const partners: PartnerSettlement[] = PARTNER_KEYS.map((key) => ({
    key,
    name: PARTNER_NAMES[key],
    sharePaise: shares[key],
    advancedPaise: advanced[key],
    payoutPaise: interimDeficit ? advanced[key] : shares[key] + advanced[key],
  }));

  const payouts = partners.reduce((sum, p) => sum + p.payoutPaise, 0);
  return {
    grossPaise: input.grossPaise,
    refundedPaise: input.refundedPaise,
    collectedPaise,
    gatewayFeePaise: input.gatewayFeePaise,
    expensesPaise,
    expensesPaidByOtherPaise: advanced.other,
    netPaise: finalNetPaise,
    packagePaise,
    directDisbursementPaise,
    reimbursableAdvancePaise,
    finalNetPaise,
    surplusPaise,
    interimDeficit,
    partners,
    unallocatedPaise: interimDeficit
      ? 0
      : collectedPaise -
        input.gatewayFeePaise -
        packagePaise -
        directDisbursementPaise -
        payouts -
        advanced.other,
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
