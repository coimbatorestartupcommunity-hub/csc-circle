import { describe, expect, it, vi, beforeEach } from "vitest";
import { adminServices } from "@/lib/admin/services";
import * as adminGate from "@/lib/admin/gate";
import { fakeAdmin } from "./helpers/fake-admin";

describe("admin member listings and startup revision unification", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("lists all members from claims even when profiles table has join issues", async () => {
    vi.spyOn(adminGate, "getAdminContext").mockResolvedValue({
      mode: "live",
      permissions: new Set(["members.read", "directory.manage"]),
    } as any);

    // More people than Supabase returns for one read, which stops at 1,000 rows.
    const time = (i: number) => new Date(Date.UTC(2026, 11, 1) - i * 100_000).toISOString();
    const number = (i: number) => `CSC-2026-${String(i + 1).padStart(6, "0")}`;
    const people = Array.from({ length: 1_071 }, (_, i) => i);
    const db = fakeAdmin({
      membership_claims: people.map((i) => ({ id: `claim-${i + 1}`, user_id: `user-${i + 1}`, full_name: `Member ${i + 1}`, linked_account_email: `member${i + 1}@example.com`, designation: "startup_founder", startup_affiliation: `Startup ${i + 1}`, status: "active", submitted_at: time(i) })),
      memberships: people.map((i) => ({ id: `mem-${i + 1}`, user_id: `user-${i + 1}`, status: "active", member_number: number(i), issued_at: time(i), created_at: time(i) })),
      profiles: [],
    });
    const supabaseAdmin = await import("@/lib/supabase/admin");
    vi.spyOn(supabaseAdmin, "createAdminClient").mockReturnValue({ ...db, auth: { admin: { listUsers: async () => ({ data: { users: [] }, error: null }) } } });

    const res = await adminServices.listMembers();
    expect(res.ok).toBe(true);
    if (!res.ok) return;

    expect(res.data).toHaveLength(1_071);
    expect(res.data[0].fullName).toBe("Member 1");
    expect(res.data[0].memberNumber).toBe("CSC-2026-000001");
    expect(res.data[0].status).toBe("active");
    expect(res.data[1_070].fullName).toBe("Member 1071");
    expect(res.data[1_070].memberNumber).toBe("CSC-2026-001071");
  });
});
