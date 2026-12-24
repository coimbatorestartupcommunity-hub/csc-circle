import { describe, expect, it } from "vitest";
import { buildAgreementReview, summariseReview } from "../src/lib/agreements/review";

const base = {
  agreement_type: "event_collaboration" as const,
  recipient_name: "Sample Partner",
  recipient_email: "partner@example.com",
  recipient_role: "Founder",
  recipient_org: "She Builds Coimbatore",
  recipient_whatsapp: "",
  effective_date: "4 Dec 2026",
  duration_label: "Event Term",
  csc_signatory_name: "K. N. Reyash",
  csc_signatory_role: "Founder, Coimbatore Startup Community",
  status: "draft" as const,
  expires_at: null,
};

const financialTerms =
  "Net revenue shared equally, one-third (33.3%) each. Every expense needs a receipt. " +
  "CSC shall email a final financial report within seven (7) business days. Not registered for GST; no GST is charged.";

describe("buildAgreementReview", () => {
  it("flags blank partner responsibilities while WhatsApp remains optional", () => {
    const groups = buildAgreementReview({ ...base, form_data: { eventName: "Meetup", eventDate: "19 Dec", eventVenue: "Living Room" } });
    const items = groups.flatMap((g) => g.items);
    expect(items.find((i) => i.id === "partner-resp")?.status).toBe("missing");
    expect(items.find((i) => i.id === "whatsapp")?.status).toBe("ok");
    expect(items.find((i) => i.id === "split")?.value).toBe("Equal shares for all 2 organisers (50% each)");
    expect(items.find((i) => i.id === "terms")?.status).toBe("missing");
  });

  it("recognises split, receipts, report, settlement and tax wording", () => {
    const groups = buildAgreementReview({
      ...base,
      form_data: {
        eventName: "Meetup",
        eventDate: "19 Dec",
        eventVenue: "Living Room",
        partnerResponsibilities: "Promote",
        entryFee: "INR 799",
        otherOrganisers: "Rotaract Club of Coimbatore Texcity",
        financialTerms,
        revenueSplit: "equal",
        receiptsRequired: "yes",
        finalReport: "yes",
        settlementTimeline: "Within 7 business days after the event",
        taxPosition: "No GST charged",
      },
    });
    const byId = Object.fromEntries(groups.flatMap((g) => g.items).map((i) => [i.id, i.status]));
    expect(byId.split).toBe("ok");
    expect(byId.terms).toBe("confirm");
    expect(byId["event-organisers"]).toBe("confirm");
    expect(byId.receipts).toBe("ok");
    expect(byId.report).toBe("ok");
    expect(byId.tax).toBe("ok");
    expect(byId.settlement).toBe("confirm");
    expect(byId["partner-resp"]).toBe("confirm");
  });

  it("names the logos on the agreement and says which one is missing", () => {
    const logo = (logos: { name: string; hasLogo: boolean }[]) => buildAgreementReview({ ...base, form_data: {} }, logos)[0].items.find((i) => i.id === "logo")!;
    expect(logo([{ name: "She Builds Coimbatore", hasLogo: true }])).toMatchObject({ status: "ok", value: "Coimbatore Startup Community, She Builds Coimbatore, Logic Intelligence Technologies (Technology Partner)" });
    expect(logo([{ name: "New Partner", hasLogo: false }])).toMatchObject({ status: "confirm", note: expect.stringContaining("No logo on file for New Partner") });
  });

  it("counts missing and confirm items", () => {
    const groups = buildAgreementReview({ ...base, form_data: {} });
    const { missing, confirm } = summariseReview(groups);
    expect(missing).toBeGreaterThan(0);
    expect(confirm).toBeGreaterThan(0);
  });

  it("adds no event sections for other agreement types", () => {
    const groups = buildAgreementReview({ ...base, agreement_type: "tech_partner", form_data: {} });
    expect(groups.map((g) => g.title)).toEqual(["Parties & signing", "Term"]);
  });
});
