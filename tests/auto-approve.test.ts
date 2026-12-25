// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const background: Promise<unknown>[] = [];
vi.mock("next/server", async (original) => ({ ...(await original<typeof import("next/server")>()), after: (work: () => Promise<unknown>) => { background.push(work()); } }));
const deliver = vi.hoisted(() => vi.fn());
vi.mock("@/lib/notifications/schedule", () => ({ scheduleNotificationDelivery: deliver }));

type Claim = { id: string; user_id: string; submitted_at: string; status: string };
const state = { claims: [] as Claim[], members: {} as Record<string, { member_number: string | null; status: string }>, numbers: 0, saveError: null as null | { message: string } };
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    rpc: async () => ({ data: `CSC-2026-${String(++state.numbers + 100).padStart(6, "0")}`, error: null }),
    from: (table: string) => ({
      select: () => ({
        in: () => ({ lte: async (_: string, before: string) => ({ data: state.claims.filter((c) => c.status !== "active" && c.submitted_at <= before).map((c) => ({ ...c })), error: null }) }),
        eq: (_: string, user: string) => ({ maybeSingle: async () => ({ data: state.members[user] ?? null, error: null }) }),
      }),
      update: (values: Record<string, string>) => {
        const save = (id: string, unless?: string) => {
          if (table === "membership_claims") Object.assign(state.claims.find((c) => c.id === id)!, values);
          else if (state.saveError) return { error: state.saveError };
          else if (state.members[id].status !== unless) Object.assign(state.members[id], values);
          return { error: null };
        };
        return { eq: (_: string, id: string) => ({ neq: async (_column: string, unless: string) => save(id, unless), then: (done: (v: unknown) => unknown) => Promise.resolve(save(id)).then(done) }) };
      },
    }),
  }),
}));

import { APPROVAL_DELAY_MS, autoApproveDueMembershipClaims, scheduleAutoApproval } from "@/lib/services/member/auto-approve";

const claim = (id: string, ageMs: number): Claim => ({ id, user_id: id, submitted_at: new Date(Date.now() - ageMs).toISOString(), status: "claim_submitted" });

beforeEach(() => { vi.useFakeTimers(); deliver.mockClear(); background.length = 0; Object.assign(state, { claims: [], members: {}, numbers: 0, saveError: null }); });
afterEach(() => vi.useRealTimers());

describe("automatic membership approval", () => {
  it("approves on time by itself, within the five minutes the website promises", async () => {
    expect(APPROVAL_DELAY_MS).toBeLessThan(5 * 60_000);
    state.claims = [claim("a", 0)];
    state.members.a = { member_number: null, status: "claim_submitted" };
    scheduleAutoApproval();
    await vi.advanceTimersByTimeAsync(APPROVAL_DELAY_MS - 1_000);
    expect(state.members.a.status).toBe("claim_submitted");
    await vi.advanceTimersByTimeAsync(4_000);
    await Promise.all(background);
    expect(state.members.a).toMatchObject({ status: "active", member_number: "CSC-2026-000101" });
    expect(deliver).toHaveBeenCalledTimes(1);
  });

  it("keeps a number that was already given and leaves suspended accounts alone", async () => {
    state.claims = [claim("a", 600_000), claim("b", 600_000)];
    state.members = { a: { member_number: "CSC-2026-000007", status: "claim_submitted" }, b: { member_number: null, status: "suspended" } };
    expect(await autoApproveDueMembershipClaims()).toBe(1);
    expect(state.members.a.member_number).toBe("CSC-2026-000007");
    expect(state.members.b.status).toBe("suspended");
    expect(state.claims[1].status).toBe("claim_submitted");
  });

  it("puts the application back when the membership could not be saved", async () => {
    state.claims = [claim("a", 600_000)];
    state.members.a = { member_number: null, status: "claim_submitted" };
    state.saveError = { message: "duplicate key" };
    expect(await autoApproveDueMembershipClaims()).toBe(0);
    expect(state.claims[0].status).toBe("claim_submitted");
    expect(deliver).not.toHaveBeenCalled();
  });

  it("keeps the number and the QR code when two runs approve the same person at once", async () => {
    state.claims = [claim("a", 600_000)];
    state.members.a = { member_number: null, status: "claim_submitted" };
    await Promise.all([autoApproveDueMembershipClaims(), autoApproveDueMembershipClaims()]);
    expect(state.members.a).toMatchObject({ status: "active", member_number: "CSC-2026-000101" });
  });
});
