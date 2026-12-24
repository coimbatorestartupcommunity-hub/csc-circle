// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { PDFDocument } from "pdf-lib";
import type { DigitalAgreementRow } from "@/lib/agreements/db";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/server", () => ({ getAuthUser: vi.fn(async () => ({ id: "u1", email: "partner@example.com" })) }));
vi.mock("@/lib/admin/gate", () => ({
  getAdminContext: vi.fn(async () => ({ mode: "live", userId: "admin", roles: ["super_admin"], permissions: new Set(["settings.manage"]) })),
  can: () => true,
}));
vi.mock("@/lib/agreements/notify", () => ({
  sendAgreementInvitationEmail: vi.fn(async () => true),
  sendAgreementInvitationWhatsApp: vi.fn(async () => ({ sent: false })),
  sendAgreementCopyEmail: vi.fn(async () => true),
  sendSignedAgreementEmailsAndAlerts: vi.fn(async () => true),
}));
const state = { row: null as DigitalAgreementRow | null, updates: [] as Record<string, unknown>[], deleted: 0 };
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: (table: string) => {
      if (table !== "digital_agreements") return { select: () => ({ in: async () => ({ data: [], error: null }) }) };
      let mode = "select";
      const chain = {
        select: () => (mode === "update" ? Object.assign(Promise.resolve({ data: [state.row], error: null }), { single: async () => ({ data: state.row, error: null }) }) : chain),
        update: (values: Record<string, unknown>) => { mode = "update"; state.updates.push(values); state.row = { ...state.row, ...values } as DigitalAgreementRow; return chain; },
        delete: () => { mode = "delete"; state.deleted++; return chain; },
        eq: () => (mode === "delete" ? Promise.resolve({ error: null }) : chain),
        in: () => chain,
        maybeSingle: async () => ({ data: state.row, error: null }),
      };
      return chain;
    },
    storage: { from: () => ({ download: async () => ({ data: null, error: { message: "none" } }) }) },
  }),
}));

import { sendAgreementCopyEmail, sendAgreementInvitationEmail, sendSignedAgreementEmailsAndAlerts } from "@/lib/agreements/notify";
import { sealMatches } from "@/lib/agreements/record";
import { POST as sign } from "@/app/api/agreements/sign/route";
import { GET as signerPdf } from "@/app/api/agreements/[token]/pdf/route";
import { DELETE, PATCH } from "@/app/api/admin/agreements/[id]/route";

const ID = "11111111-1111-4111-8111-111111111111";
const TOKEN = "t".repeat(64);
const sections = [{ heading: "1. First", clauses: ["1.1 Fee: The fee is 4.0%."] }, { heading: "2. Second", clauses: ["2.1 Text."] }];
const row = (over: Partial<DigitalAgreementRow> = {}): DigitalAgreementRow => ({
  id: ID, reference_code: "CSC-AGR-2026-TEST", agreement_type: "custom", title: "Test Agreement", subtitle: "Terms", eyebrow: "Test", recipient_name: "Asha Rao", recipient_email: "partner@example.com",
  recipient_role: "Founder", recipient_org: "Sample Partner", recipient_whatsapp: "", leadership_role: null, effective_date: "2026-12-01", duration_label: "12 Months", form_data: {}, sections,
  csc_signatory_name: "K. N. Reyash", csc_signatory_role: "Founder & President, Coimbatore Startup Community", signing_token: TOKEN, status: "sent", expires_at: "2099-01-01T00:00:00Z", partner_logo_path: null,
  signed_name: null, signed_email: null, signed_role: null, signed_org: null, signed_at: null, signed_ip: null, signed_user_agent: null, signed_user_id: null, document_hash: null,
  amendments: [], issued_at: "2026-12-01T00:00:00Z", accepted_sections: null, created_by: null, created_at: "", updated_at: "", ...over,
});
const headers = { "Content-Type": "application/json", origin: "https://csc.test", host: "csc.test", "x-forwarded-for": "203.0.113.9" };
const post = (body: unknown) => sign(new Request("https://csc.test/api/agreements/sign", { method: "POST", headers, body: JSON.stringify(body) }));
const patch = (action: string) => PATCH(new Request("https://csc.test/api/admin/agreements/x", { method: "PATCH", headers, body: JSON.stringify({ action }) }), { params: Promise.resolve({ id: ID }) });
const signature = { token: TOKEN, signedName: "Asha Rao", signedRole: "Founder", signedOrg: "Sample Partner", accepted: true };

beforeEach(() => { state.row = row(); state.updates = []; state.deleted = 0; vi.clearAllMocks(); });

describe("signing an agreement", () => {
  it("refuses until every section is accepted", async () => {
    const res = await post({ ...signature, acceptedSections: ["1. First"] });
    expect(res.status).toBe(422);
    expect((await res.json()).error).toContain("1 section is not accepted yet");
    expect(state.updates).toHaveLength(0);
  });

  it("saves a seal that can be checked later and emails the signed PDF", async () => {
    const res = await post({ ...signature, acceptedSections: sections.map((s) => s.heading) });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ ok: true, emailed: true, agreement: { status: "signed" } });
    expect(state.row).toMatchObject({ status: "signed", accepted_sections: 2, signed_email: "partner@example.com" });
    expect(sealMatches(state.row!)).toBe(true);
    const sent = vi.mocked(sendSignedAgreementEmailsAndAlerts).mock.calls[0][0];
    expect(sent.agreementUrl).toContain(`/agreements/sign/${TOKEN}`);
    expect((await PDFDocument.load(new Uint8Array(sent.pdfBuffer))).getPageCount()).toBeGreaterThan(0);
  });

  it("stays signed and says so when the email fails", async () => {
    vi.mocked(sendSignedAgreementEmailsAndAlerts).mockRejectedValueOnce(new Error("mail server down"));
    const res = await post({ ...signature, acceptedSections: sections.map((s) => s.heading) });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ ok: true, emailed: false });
  });

  it("offers the same PDF on the signing page before and after signing", async () => {
    for (const status of ["sent", "signed"] as const) {
      state.row = row(status === "signed" ? { status, signed_name: "Asha Rao", signed_at: "2026-12-02T10:00:00Z", document_hash: "a".repeat(64) } : { status });
      const res = await signerPdf(new Request(`https://csc.test/api/agreements/${TOKEN}/pdf`), { params: Promise.resolve({ token: TOKEN }) });
      expect(res.headers.get("content-type")).toBe("application/pdf");
      expect(res.headers.get("content-disposition")).toBe('attachment; filename="CSC-AGR-2026-TEST.pdf"');
      expect(new TextDecoder().decode((await res.arrayBuffer()).slice(0, 5))).toBe("%PDF-");
    }
  });
});

describe("the administrator's actions", () => {
  it("sends a draft with its PDF and reports an email that failed", async () => {
    state.row = row({ status: "draft", issued_at: null });
    vi.mocked(sendAgreementInvitationEmail).mockResolvedValueOnce(false);
    const res = await patch("send");
    expect(await res.json()).toMatchObject({ ok: true, emailed: false, whatsapp: false });
    expect(state.row).toMatchObject({ status: "sent", issued_at: expect.any(String) });
    expect(vi.mocked(sendAgreementInvitationEmail).mock.calls[0][1]?.filename).toBe("CSC-AGR-2026-TEST.pdf");
  });

  it("sends the current PDF and, after an amendment, the signed original too", async () => {
    const signed = row({ status: "signed", signed_name: "Asha Rao", signed_at: "2026-12-02T10:00:00Z", document_hash: "b".repeat(64) });
    state.row = { ...signed, amendments: [{ number: 1, amended_at: "2026-12-24T12:00:00Z", confirmed_by: "Test", changes: ["Clause 1.1 was corrected."], previous: { ...signed, document_hash: "a".repeat(64) } }] };
    expect((await patch("email_copy")).status).toBe(200);
    expect(vi.mocked(sendAgreementCopyEmail).mock.calls[0][1].map((file) => file.filename)).toEqual(["CSC-AGR-2026-TEST.pdf", "CSC-AGR-2026-TEST-original.pdf"]);
    state.row = row();
    expect((await patch("email_copy")).status).toBe(409);
  });

  it("never deletes a signed agreement", async () => {
    const remove = () => DELETE(new Request("https://csc.test/api/admin/agreements/x", { method: "DELETE", headers }), { params: Promise.resolve({ id: ID }) });
    state.row = row({ status: "signed" });
    expect((await remove()).status).toBe(409);
    expect(state.deleted).toBe(0);
    state.row = row({ status: "draft" });
    expect((await remove()).status).toBe(200);
  });
});
