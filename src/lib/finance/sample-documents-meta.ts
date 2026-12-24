/** Labels for the sample documents on the Email & PDF Studio page. Plain data, safe to import from any component. */
export const SAMPLE_KINDS = ["receipt", "invoice", "report", "report-receipts"] as const;
export type SampleKind = (typeof SAMPLE_KINDS)[number];

export const SAMPLE_LABELS: Record<SampleKind, { title: string; description: string }> = {
  receipt: { title: "Payment Receipt", description: "The receipt each attendee gets after paying." },
  invoice: { title: "Invoice", description: "The invoice each attendee gets with the receipt." },
  report: { title: "Financial Report", description: "Income, expenses and the equal split between the organizations." },
  "report-receipts": { title: "Report with Receipts", description: "The same report with every payment listed and the expense receipts attached." },
};
