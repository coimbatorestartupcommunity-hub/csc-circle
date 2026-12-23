import type { EntryType, ExpenseFundingSource, FinancialSummary, PartnerSettlement } from "@/lib/finance/event-finance";

/** An event's ledger as the admin screens receive it. */
export interface FinancePanelEvent {
  id: string;
  title: string;
  paymentCount: number;
  attendeeCount: number;
  feesComplete: boolean;
  warnings: string[];
  closedAt: string | null;
  reportDate: string | null;
  summary: Omit<FinancialSummary, "partners"> & { partners: (Omit<PartnerSettlement, "logo"> & { hasLogo: boolean })[] };
  expenses: {
    id: string;
    description: string;
    category: string;
    amountPaise: number;
    paidBy: string;
    fundingSource?: ExpenseFundingSource;
    entryType?: EntryType;
    incurredOn: string;
    notes: string | null;
    hasReceipt: boolean;
  }[];
}
