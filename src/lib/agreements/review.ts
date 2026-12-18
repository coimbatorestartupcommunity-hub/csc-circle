import type { DigitalAgreementRow } from "@/lib/agreements/db";

/**
 * Pre-send review checklist for an agreement.
 *
 * Pure function (no I/O) so it can be unit tested. It does not decide anything: it lists the
 * terms a human must verify before clicking "Send for Signing", and flags what is missing
 * or needs an explicit confirmation.
 */
export type ReviewStatus = "ok" | "confirm" | "missing";

export interface ReviewItem {
  id: string;
  label: string;
  value: string;
  status: ReviewStatus;
  note?: string;
}

export interface ReviewGroup {
  title: string;
  items: ReviewItem[];
}

type ReviewInput = Pick<
  DigitalAgreementRow,
  | "agreement_type"
  | "recipient_name"
  | "recipient_email"
  | "recipient_role"
  | "recipient_org"
  | "recipient_whatsapp"
  | "effective_date"
  | "duration_label"
  | "form_data"
  | "csc_signatory_name"
  | "csc_signatory_role"
  | "partner_logo_path"
  | "status"
  | "expires_at"
>;

const present = (v: string | undefined | null) => Boolean(v && v.trim());
const clip = (v: string, n = 220) => (v.length > n ? `${v.slice(0, n - 1).trimEnd()}…` : v);

export function buildAgreementReview(a: ReviewInput): ReviewGroup[] {
  const fd = a.form_data ?? {};
  const groups: ReviewGroup[] = [];

  groups.push({
    title: "Parties & signing",
    items: [
      {
        id: "csc-party",
        label: "CSC signatory",
        value: `${a.csc_signatory_name}, ${a.csc_signatory_role}`,
        status: "ok",
      },
      {
        id: "counterparty",
        label: "Counterparty",
        value: `${a.recipient_name}, ${a.recipient_role || "role not set"}, ${a.recipient_org || "organisation not set"}`,
        status: present(a.recipient_org) && present(a.recipient_role) ? "confirm" : "missing",
        note: "Confirm this person is authorised to sign on behalf of the organisation (for a club, the President or an office-bearer named in its constitution).",
      },
      {
        id: "email-lock",
        label: "Sign-in email lock",
        value: a.recipient_email,
        status: "confirm",
        note: "Only this exact email address can open and sign. A typo here locks the partner out.",
      },
      {
        id: "whatsapp",
        label: "WhatsApp number",
        value: present(a.recipient_whatsapp) ? a.recipient_whatsapp : "Not on file",
        status: "ok",
        note: present(a.recipient_whatsapp) ? undefined : "The invitation will go by email only.",
      },
      {
        id: "logo",
        label: "Partner logo",
        value: a.partner_logo_path ? "Attached" : "Not attached",
        status: "ok",
        note: a.partner_logo_path ? undefined : "Optional, the partner can still upload one while signing.",
      },
    ],
  });

  groups.push({
    title: "Term",
    items: [
      { id: "effective", label: "Effective date", value: a.effective_date, status: "confirm" },
      { id: "duration", label: "Term", value: a.duration_label, status: "ok" },
      {
        id: "window",
        label: "Signing window",
        value: "30 days from the moment you click Send for Signing",
        status: "ok",
      },
    ],
  });

  if (a.agreement_type === "event_collaboration") {
    const fin = fd.financialTerms ?? "";
    const splitStated = present(fd.revenueSplit);
    const gstStated = present(fd.taxPosition);
    const receiptsStated = present(fd.receiptsRequired);
    const reportStated = present(fd.finalReport);
    const settlementStated = present(fd.settlementTimeline);

    groups.push({
      title: "Event",
      items: [
        { id: "event-name", label: "Event name", value: fd.eventName || "Not set", status: present(fd.eventName) ? "confirm" : "missing", note: "Check it matches the poster and the event page exactly." },
        { id: "event-date", label: "Date & time", value: fd.eventDate || "Not set", status: present(fd.eventDate) ? "ok" : "missing" },
        { id: "event-venue", label: "Venue", value: fd.eventVenue || "Not set", status: present(fd.eventVenue) ? "ok" : "missing" },
      ],
    });

    groups.push({
      title: "Responsibilities",
      items: [
        {
          id: "csc-resp",
          label: "CSC will",
          value: present(fd.cscResponsibilities) ? clip(fd.cscResponsibilities) : "Template default will be used",
          status: present(fd.cscResponsibilities) ? "ok" : "confirm",
        },
        {
          id: "partner-resp",
          label: "Partner will",
          value: present(fd.partnerResponsibilities) ? clip(fd.partnerResponsibilities) : "Blank: the template default (venue and equipment) would be printed",
          status: present(fd.partnerResponsibilities) ? "confirm" : "missing",
          note: "This wording must be confirmed by CSC before sending. Each party's assigned tasks cannot be withdrawn without consent.",
        },
      ],
    });

    groups.push({
      title: "Money",
      items: [
        { id: "terms", label: "Financial terms", value: present(fin) ? clip(fin, 320) : "Template default: zero-cost, no revenue sharing", status: present(fin) ? "confirm" : "missing" },
        { id: "split", label: "Revenue split stated", value: fd.revenueSplit === "equal_thirds" ? "Equal thirds (33.33% each)" : fd.revenueSplit === "equal_half" ? "Equal halves (50% / 50%)" : fd.revenueSplit === "custom" ? "Custom organisation-by-organisation split" : "Not stated", status: splitStated ? "ok" : "missing" },
        { id: "receipts", label: "Receipts required for expenses", value: fd.receiptsRequired === "yes" ? "Yes - valid bills/receipts mandatory" : fd.receiptsRequired === "no" ? "No" : fd.receiptsNotes || "Custom", status: receiptsStated ? "ok" : "missing" },
        { id: "report", label: "Final financial report after the event", value: fd.finalReport === "yes" ? "Yes - consolidated report and ledger" : fd.finalReport === "opted_out" ? "Opted out - net transfer after 4.0% fee only" : fd.finalReportNotes || "Custom", status: reportStated ? "ok" : "missing" },
        { id: "settlement", label: "Settlement timeline", value: fd.settlementTimeline || "Not stated", status: settlementStated ? "confirm" : "missing", note: "Confirm the stated T+2 and post-event payout timing is achievable." },
        { id: "tax", label: "Tax position", value: fd.taxPosition || "Not stated", status: gstStated ? "ok" : "missing" },
      ],
    });

    groups.push({
      title: "Standard clauses to read",
      items: [
        { id: "refunds", label: "Attendee refunds (Clause 3.7)", value: "Governed by the cancellation and refund terms published on the platform at registration; organisers' cancellation without rescheduling offers every attendee a refund; no amounts stated", status: "ok" },
        { id: "cancel", label: "Cancellation & force majeure (Clauses 6.1 to 6.4)", value: "Reschedule within 45 days; costs on cancellation shared in the revenue proportion; mutual indemnity", status: "confirm" },
        { id: "authority", label: "Authority to sign (Clause 9.2)", value: "Each signatory confirms authority and any club-board or district approval", status: "confirm", note: "For the Rotaract club, check that the President can sign for the club without a separate board resolution." },
        { id: "ip-media", label: "Logos, media & publicity (Clause 10)", value: "Logo licence for this event only; co-branded material approved first; photography notice for attendees", status: "ok" },
        { id: "confidentiality", label: "Confidentiality (Clause 11)", value: "Budgets, reports and attendee data stay between the organisers for two years", status: "ok" },
        { id: "default", label: "Assigned tasks & default (Clause 12.1 to 12.3)", value: "Assigned tasks cannot be withdrawn without consent; 5 days to cure; termination settles costs to date", status: "confirm" },
        { id: "disputes", label: "Disputes (Clause 12.4)", value: "15 days of discussion, then a sole arbitrator under the Arbitration and Conciliation Act, 1996, seat Coimbatore", status: "confirm", note: "Have a lawyer glance at the arbitration and stamp duty clauses (12.4 and 13.7) before the first agreement goes out." },
        { id: "data", label: "Attendance data (Clause 4, DPDP Act)", value: "Only attendance data is shared, among the three organisers' Main Persons; contact details only with attendee opt-in; deleted within 30 days of the final report", status: "ok" },
        { id: "law", label: "Governing law & e-signature (Clause 8.2)", value: "India, Coimbatore courts, IT Act s.10A", status: "ok" },
      ],
    });
  }

  return groups;
}

export function summariseReview(groups: ReviewGroup[]): { missing: number; confirm: number } {
  let missing = 0;
  let confirm = 0;
  for (const g of groups) {
    for (const i of g.items) {
      if (i.status === "missing") missing += 1;
      else if (i.status === "confirm") confirm += 1;
    }
  }
  return { missing, confirm };
}
