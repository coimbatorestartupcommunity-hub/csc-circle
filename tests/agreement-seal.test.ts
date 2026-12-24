// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { DigitalAgreementRow } from "@/lib/agreements/db";

vi.mock("server-only", () => ({}));
const state = { rows: [] as DigitalAgreementRow[] };
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: () => {
      const query = { hash: "", older: "" };
      const chain = {
        select: () => chain,
        eq: (column: string, value: string) => { if (column === "document_hash") query.hash = value; return chain; },
        contains: (_: string, json: string) => { query.older = JSON.parse(json)[0].previous.document_hash; return chain; },
        maybeSingle: async () => ({
          data: state.rows.find((row) => query.hash ? row.document_hash === query.hash : row.amendments.some((a) => a.previous.document_hash === query.older)) ?? null,
          error: null,
        }),
      };
      return chain;
    },
  }),
}));

import { computeAgreementHash } from "@/lib/agreements/hash";
import { findAgreementBySeal, maskName, originalVersion, sealMatches } from "@/lib/agreements/record";
import { POST } from "@/app/api/agreements/verify/route";

const text = (body: string) => [{ heading: "1. Terms", clauses: [body] }];
const base = { referenceCode: "CSC-AGR-2026-TEST", agreementType: "custom", title: "Test Agreement", recipientEmail: "Partner@Example.com", effectiveDate: "2026-12-01", signedName: "Asha Rao" };

/** A signed agreement as the database returns it, with the time written the way the database writes it. */
function signed(): DigitalAgreementRow {
  return {
    id: "a1", reference_code: base.referenceCode, agreement_type: "custom", title: base.title, subtitle: "", eyebrow: "", recipient_name: "Asha Rao", recipient_email: "partner@example.com",
    recipient_role: "Founder", recipient_org: "Sample Partner", recipient_whatsapp: "", leadership_role: null, effective_date: base.effectiveDate, duration_label: "Event Term", form_data: {},
    sections: text("1.1 The first text."), csc_signatory_name: "K. N. Reyash", csc_signatory_role: "Founder & President", signing_token: "t", status: "signed", expires_at: null, partner_logo_path: null,
    signed_name: "Asha Rao", signed_email: "partner@example.com", signed_role: "Founder", signed_org: "Sample Partner", signed_at: "2026-12-02T10:00:00.12+00:00", signed_ip: null, signed_user_agent: null, signed_user_id: null,
    document_hash: computeAgreementHash({ ...base, sections: text("1.1 The first text."), signedAt: "2026-12-02T10:00:00.120Z" }),
    amendments: [], issued_at: null, accepted_sections: 1, created_by: null, created_at: "", updated_at: "",
  };
}

function amended(): DigitalAgreementRow {
  const row = signed();
  const amended_at = "2026-12-24T12:00:00+00:00";
  const sections = text("1.1 The second text.");
  return {
    ...row,
    sections,
    document_hash: computeAgreementHash({ ...base, sections, signedAt: row.signed_at, amendment: { number: 1, amendedAt: amended_at, replaces: row.document_hash! } }),
    amendments: [{ number: 1, amended_at, confirmed_by: "Test Person", changes: ["Clause 1.1 was corrected."], previous: { ...row } }],
  };
}

const check = (code: string) =>
  POST(new Request("https://csc.test/api/agreements/verify", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ code }) }));

beforeEach(() => { state.rows = []; });

describe("agreement seals", () => {
  it("finds a signed agreement and shows no private details", async () => {
    state.rows = [signed()];
    const result = await findAgreementBySeal(state.rows[0].document_hash!);
    expect(result).toEqual({ reference: base.referenceCode, title: base.title, signedAt: "2026-12-02T10:00:00.12+00:00", signatory: "A**a R.", organisation: "Sample Partner", version: "current", amendedAt: null, replacedAt: null });
  });

  it("does not confirm a text that was changed without a new seal", async () => {
    const row = { ...signed(), sections: text("1.1 A changed text.") };
    state.rows = [row];
    expect(sealMatches(row)).toBe(false);
    expect(await findAgreementBySeal(row.document_hash!)).toBeNull();
  });

  it("confirms both the signed original and the amended text", async () => {
    const row = amended();
    state.rows = [row];
    expect(sealMatches(row)).toBe(true);
    expect(await findAgreementBySeal(row.document_hash!)).toMatchObject({ version: "current", amendedAt: "2026-12-24T12:00:00+00:00", replacedAt: null });
    expect(await findAgreementBySeal(row.amendments[0].previous.document_hash!)).toMatchObject({ version: "original", amendedAt: null, replacedAt: "2026-12-24T12:00:00+00:00" });
    expect(originalVersion(row).sections[0].clauses[0]).toBe("1.1 The first text.");
    expect(sealMatches(originalVersion(row))).toBe(true);
  });

  it("answers the public check: genuine, unknown and not a code", async () => {
    state.rows = [signed()];
    const genuine = await check(` ${state.rows[0].document_hash!.toUpperCase()} `);
    expect(genuine.status).toBe(200);
    expect((await genuine.json()).agreement.reference).toBe(base.referenceCode);
    expect(await (await check("0".repeat(64))).json()).toEqual({ ok: true, agreement: null });
    expect((await check("not a code")).status).toBe(422);
  });

  it("masks names", () => {
    expect([maskName("Al"), maskName("Asha"), maskName(" Vikash  Saravanan "), maskName(null)]).toEqual(["A*", "A**a", "V****h S.", null]);
  });
});
