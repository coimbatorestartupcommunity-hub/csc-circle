/** Labels for the admin sample-document buttons. Plain data, safe to import from any component. */
export const SAMPLE_KINDS = ["receipt", "report", "report-receipts"] as const;
export type SampleKind = (typeof SAMPLE_KINDS)[number];

export const SAMPLE_LABELS: Record<SampleKind, { title: string; description: string }> = {
  receipt: { title: "Payer receipt", description: "The receipt each attendee gets after paying." },
  report: { title: "Financial report", description: "Income, expenses and the equal three-way split." },
  "report-receipts": { title: "Report with receipts", description: "The same report with the expense receipts attached." },
};
