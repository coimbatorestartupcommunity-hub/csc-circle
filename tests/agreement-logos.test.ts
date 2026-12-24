// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import type { DigitalAgreementRow } from "@/lib/agreements/db";

const ID = { csc: "7c5a9307-4483-4af1-929d-4388a4c92420", lit: "b2c340a9-8eaf-41c6-93dd-a156990b87e8", one: "aa2b4beb-fd3f-47d6-b76d-9affd743172d", two: "204aa8f3-0931-4b50-8154-f945417f4372", bare: "9fb0f490-4f52-4217-8f7c-a4079580ad86" };
const EVENT = "dcfbab9b-e02e-4f53-82d2-a8f64fdc1580";
const LOGO = "11111111-2222-4333-8444-555555555555";
const state = vi.hoisted(() => ({ uploaded: null as Buffer | null, inserted: null as Record<string, unknown> | null, emailedPdf: null as unknown }));

const organizations = [
  { id: ID.csc, name: "Coimbatore Startup Community", slug: "csc-circle", logo_path: "/brand/csc-logo.png" },
  { id: ID.lit, name: "Logic Intelligence Technologies", slug: "logic-intelligence-technologies", logo_path: "/brand/lit.png" },
  { id: ID.one, name: "Partner One", slug: "partner-one", logo_path: `collaboration-logos/${LOGO}.webp` },
  { id: ID.two, name: "Partner Two", slug: "partner-two", logo_path: "/brand/outlier-logo.png" },
  { id: ID.bare, name: "No Logo Club", slug: "no-logo-club", logo_path: null },
];
const event = { id: EVENT, title: "Founders' Evening", starts_at: "2027-01-16T10:30:00Z", ends_at: "2027-01-16T13:30:00Z", venue: "Hall A, Coimbatore", location: "Coimbatore", admission: "paid", price_minor: 49900, price_per_attendee: 499 };

vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: (table: string) => {
      let ids: string[] | null = null;
      const rows = () => (table === "events" ? [event] : organizations).filter((row) => !ids || ids.includes(row.id));
      const query = {
        select: () => query, eq: (column: string, value: string) => { if (column === "id") ids = [value]; return query; }, in: (_: string, values: string[]) => { ids = values; return query; },
        maybeSingle: async () => ({ data: rows()[0] ?? null, error: null }),
        then: (done: (value: unknown) => unknown) => Promise.resolve({ data: rows(), error: null }).then(done),
      };
      return query;
    },
  }),
}));
vi.mock("@/lib/agreements/db", () => ({
  downloadPartnerLogo: async () => state.uploaded,
  agreementsTable: () => ({ insert: (row: Record<string, unknown>) => { state.inserted = row; return { select: () => ({ single: async () => ({ data: { id: "a", amendments: [], ...row }, error: null }) }) }; } }),
}));
vi.mock("@/lib/admin/reserved-access", () => ({ reservedAccess: async () => ({ admin: { userId: "u" }, refusal: null }), recordActivity: async () => undefined }));
vi.mock("@/lib/admin/gate", () => ({ getAdminContext: vi.fn(), can: () => true }));
vi.mock("@/lib/auth/http", async (original) => ({ ...(await original<object>()), isSafeOrigin: () => true }));
vi.mock("@/lib/agreements/notify", () => ({ sendAgreementInvitationEmail: async (_: unknown, file: unknown) => { state.emailedPdf = file; return true; } }));

import { agreementLogos } from "@/lib/agreements/record";
import { POST } from "@/app/api/admin/agreements/route";

const row = (fields: Partial<DigitalAgreementRow>) => ({ agreement_type: "event_collaboration", recipient_name: "A Person", recipient_org: "Partner One", partner_logo_path: null, form_data: {}, ...fields }) as DigitalAgreementRow;
const create = (body: Record<string, unknown>) => POST(new NextRequest("https://csc.example/api/admin/agreements", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ recipientName: "A Person", recipientEmail: "a@example.com", recipientRole: "Head", effectiveDate: "2026-12-26", ...body }) }));

beforeEach(() => { state.uploaded = null; state.inserted = null; state.emailedPdf = null; });
afterEach(() => vi.restoreAllMocks());

describe("logos on an agreement", () => {
  it("follow the chosen organisations, the second party first, even when a name was changed later", async () => {
    const logos = await agreementLogos(row({ recipient_org: "Partner One (old name)", form_data: { organizationId: ID.one, otherOrganizationIds: ID.two, otherOrganisers: "Partner Two" } }));
    expect(logos.map((l) => [l.name, l.src])).toEqual([["Partner One (old name)", `/api/collaborations/logo/${LOGO}`], ["Partner Two", "/brand/outlier-logo.png"]]);
  });

  it("are found by name for older agreements, whatever the capital letters", async () => {
    const logos = await agreementLogos(row({ recipient_org: "PARTNER ONE", form_data: { otherOrganisers: "partner two" } }));
    expect(logos.map((l) => l.src)).toEqual([`/api/collaborations/logo/${LOGO}`, "/brand/outlier-logo.png"]);
  });

  it("never repeat the community or the Technology Partner, and say when one is missing", async () => {
    const logos = await agreementLogos(row({ recipient_org: "No Logo Club", form_data: { otherOrganisers: "Logic Intelligence Technologies, Coimbatore Startup Community" } }));
    expect(logos).toEqual([{ name: "No Logo Club", logo: null, src: null }]);
  });

  it("use the uploaded logo first, and show no company logo for someone who signs as a person", async () => {
    expect(await agreementLogos(row({ agreement_type: "speaker_mentor" }))).toEqual([]);
    state.uploaded = Buffer.from("logo");
    expect((await agreementLogos(row({})))[0].logo).toEqual(state.uploaded);
    expect((await agreementLogos(row({ agreement_type: "speaker_mentor" })))[0].name).toBe("A Person");
    expect(await agreementLogos(row({ agreement_type: "tech_partner" }))).toEqual([]);
  });
});

describe("creating an agreement", () => {
  it("takes the names and the event from the database, and sends the PDF with the logos", async () => {
    const response = await create({
      agreementType: "event_collaboration", recipientOrg: "A wrong name", organizationId: ID.one, otherOrganizationIds: [ID.two, ID.csc, ID.one], eventId: EVENT, sendEmail: true,
      formData: { eventName: "A wrong event", partnerResponsibilities: "Volunteers" },
    });
    expect(response.status).toBe(201);
    expect(state.inserted).toMatchObject({ recipient_org: "Partner One", form_data: { organizationId: ID.one, otherOrganizationIds: ID.two, otherOrganisers: "Partner Two", eventName: "Founders' Evening", eventDate: "16 January 2027 (Saturday), 4:00 pm to 7:00 pm IST", eventVenue: "Hall A, Coimbatore", entryFee: "INR 499" } });
    const text = JSON.stringify(state.inserted!.sections);
    expect(text).toContain("one-third (33.33%) each, between Coimbatore Startup Community, Partner One and Partner Two");
    expect(text).not.toContain("wrong");
    expect(state.emailedPdf).toMatchObject({ pdf: expect.anything() });
  });

  it("refuses what is incomplete or no longer exists", async () => {
    expect((await create({ agreementType: "sponsorship", organizationId: ID.one, formData: { eventName: "E" } })).status).toBe(422);
    expect((await create({ agreementType: "strategic_mou", organizationId: ID.csc, formData: { collaborationScope: "S" } })).status).toBe(422);
    expect((await create({ agreementType: "strategic_mou", organizationId: EVENT, formData: { collaborationScope: "S" } })).status).toBe(422);
    expect(state.inserted).toBeNull();
  });
});
