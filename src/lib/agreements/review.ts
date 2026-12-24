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
  | "status"
  | "expires_at"
>;

const present = (v: string | undefined | null) => Boolean(v && v.trim());
const clip = (v: string, n = 220) => (v.length > n ? `${v.slice(0, n - 1).trimEnd()}…` : v);

/** `logos` are the organisations on the agreement, with whether a logo is on file for each. */
export function buildAgreementReview(a: ReviewInput, logos: { name: string; hasLogo: boolean }[] = []): ReviewGroup[] {
  const fd = a.form_data ?? {};
  const signsAsPerson = a.agreement_type === "leadership_charter" || a.agreement_type === "speaker_mentor";
  const withoutLogo = logos.filter((l) => !l.hasLogo).map((l) => l.name);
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
        value: [a.recipient_name, a.recipient_role || "role not set", a.recipient_org || (signsAsPerson ? "" : "organisation not set")].filter(Boolean).join(", "),
        status: (signsAsPerson || present(a.recipient_org)) && present(a.recipient_role) ? "confirm" : "missing",
        note: signsAsPerson ? "Check the spelling of the name: it is printed in the agreement." : "Confirm this person is authorised to sign on behalf of the organisation (for a club, the President or an office-bearer named in its constitution).",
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
        label: "Logos on the agreement",
        value: ["Coimbatore Startup Community", ...logos.filter((l) => l.hasLogo).map((l) => l.name), "Logic Intelligence Technologies (Technology Partner)"].join(", "),
        status: withoutLogo.length ? "confirm" : "ok",
        note: withoutLogo.length ? `No logo on file for ${withoutLogo.join(" and ")}. Add it to the organisation (New Digital Agreement, then Edit beside its name). The signer can also upload one on the signing page.` : undefined,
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
    const isFree = fd.financialMode === "zero_cost";
    const isCustomSplit = fd.revenueSplit === "custom";
    const others = fd.otherOrganisers?.trim();
    const organisers = ["Coimbatore Startup Community", a.recipient_org || a.recipient_name, ...(others ?? "").split(",").map((name) => name.trim())].filter(Boolean);

    groups.push({
      title: "Event",
      items: [
        { id: "event-name", label: "Event name", value: fd.eventName || "Not set", status: present(fd.eventName) ? "confirm" : "missing", note: "Check it matches the poster and the event page exactly." },
        { id: "event-date", label: "Date & time", value: fd.eventDate || "Not set: “to be confirmed” is printed", status: present(fd.eventDate) ? "ok" : "missing" },
        { id: "event-organisers", label: "Organisers", value: organisers.join(", "), status: "confirm", note: "Every organiser is named here, because the revenue is shared between them. Each one needs an agreement of its own." },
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
          value: present(fd.partnerResponsibilities) ? clip(fd.partnerResponsibilities) : "Not set: the agreement would only refer to the event plan",
          status: present(fd.partnerResponsibilities) ? "confirm" : "missing",
          note: "This wording must be confirmed by CSC before sending. Each party's assigned tasks cannot be withdrawn without consent.",
        },
      ],
    });

    groups.push({
      title: "Money",
      items: [
        { id: "terms", label: "Kind of event", value: isFree ? "Free event, no revenue to share" : `Paid event, entry fee ${fd.entryFee || "not stated"}`, status: isFree || present(fd.entryFee) ? "confirm" : "missing" },
        { id: "split", label: "Revenue split (Clauses 3.1 and 3.2)", value: isFree ? "Nothing to share" : isCustomSplit ? "As agreed in writing" : `Equal shares for all ${organisers.length} organisers (${(100 / organisers.length).toFixed(organisers.length === 2 ? 0 : 2)}% each)`, status: isCustomSplit && !isFree ? "confirm" : "ok", note: isFree ? undefined : "After refunds, the 4.0% platform fee, gateway taxes and charges, and net event expenses." },
        { id: "notes", label: "Other agreements about money", value: present(fin) ? clip(fin, 320) : "None", status: present(fin) ? "confirm" : "ok" },
        { id: "receipts", label: "Receipts for expenses (Clause 3.3)", value: fd.receiptsRequired === "yes" ? "Needed for every expense" : fd.receiptsRequired === "custom" ? fd.receiptsNotes || "Other rule, not described" : "Added wherever there is one", status: fd.receiptsRequired === "custom" && !present(fd.receiptsNotes) ? "missing" : "ok" },
        { id: "report", label: "Final financial report (Clause 3.5)", value: fd.finalReport === "opted_out" ? "No report, only the net amount in writing" : fd.finalReport === "custom" ? fd.finalReportNotes || "Other arrangement, not described" : "Within seven business days after the event", status: fd.finalReport === "custom" && !present(fd.finalReportNotes) ? "missing" : "ok" },
        { id: "settlement", label: "Payout", value: fd.settlementTimeline || "T+2 settlement, payout within seven business days after the event", status: "confirm", note: "Check that this timing is possible." },
        { id: "tax", label: "Taxes", value: fd.taxPosition || "Each organisation is responsible for its own taxes on its share", status: "ok" },
      ],
    });

    groups.push({
      title: "Standard clauses to read",
      items: [
        { id: "refunds", label: "Attendee refunds (Clause 3.7)", value: "Governed by the cancellation and refund terms published on the platform at registration; organisers' cancellation without rescheduling offers every attendee a refund; no amounts stated", status: "ok" },
        { id: "cancel", label: "Cancellation & force majeure (Clauses 6.1 to 6.4)", value: "Reschedule within 45 days; costs on cancellation shared in the revenue proportion; mutual indemnity", status: "confirm" },
        { id: "authority", label: "Authority to sign (Clause 9.2)", value: "Each signatory confirms authority and any club-board or district approval", status: "confirm", note: "Check whether the organisation needs a board decision before this person may sign." },
        { id: "ip-media", label: "Logos, media & publicity (Clause 10)", value: "Logo licence for this event only; co-branded material approved first; photography notice for attendees", status: "ok" },
        { id: "confidentiality", label: "Confidentiality (Clause 11)", value: "Budgets, reports and attendee data stay between the organisers for two years", status: "ok" },
        { id: "default", label: "Assigned tasks & default (Clause 12.1 to 12.3)", value: "Assigned tasks cannot be withdrawn without consent; 5 days to cure; termination settles costs to date", status: "confirm" },
        { id: "disputes", label: "Disputes (Clause 12.4)", value: "15 days of discussion, then a sole arbitrator under the Arbitration and Conciliation Act, 1996, seat Coimbatore", status: "confirm" },
        { id: "data", label: "Attendance data (Clause 4, DPDP Act)", value: "Only attendance data is shared, among the organisers' Main Persons; contact details only with attendee opt-in; deleted within 30 days of the final report", status: "ok" },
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
