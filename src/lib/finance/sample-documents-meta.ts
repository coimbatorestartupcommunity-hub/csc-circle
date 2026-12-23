/** Labels for the admin sample-document buttons. Plain data, safe to import from any component. */
export const SAMPLE_KINDS = ["receipt", "invoice", "report", "report-receipts"] as const;
export type SampleKind = (typeof SAMPLE_KINDS)[number];

export const SAMPLE_LABELS: Record<SampleKind, { title: string; description: string }> = {
  receipt: { title: "Payer receipt", description: "The receipt each attendee gets after paying." },
  invoice: { title: "Payer invoice", description: "The invoice each attendee gets with the receipt." },
  report: { title: "Financial report", description: "Income, expenses and the equal split between the organizations." },
  "report-receipts": { title: "Report with receipts", description: "The same report with every payment listed and the expense receipts attached." },
};
