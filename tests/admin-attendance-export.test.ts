// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const mocks = vi.hoisted(() => ({ list: vi.fn(), log: [] as Record<string, unknown>[], full: true }));
vi.mock("@/lib/admin/gate", () => ({ getAdminContext: async () => ({ mode: "live", userId: "u1", roles: [mocks.full ? "super_admin" : "admin"] }), can: () => mocks.full }));
vi.mock("@/lib/admin/services", () => ({ adminServices: { listRegistrations: mocks.list } }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ from: () => ({ insert: async (row: Record<string, unknown>) => { mocks.log.push(row); return { error: null }; } }) }) }));

import { GET } from "@/app/api/admin/attendance/export/route";
import { csvCell, csvDateTime, csvPhone } from "@/lib/csv";
import type { EventRegistration } from "@/types/member";

const row: EventRegistration = {
  id: "registration-1", eventId: "event-1", eventTitle: 'Founders "Connect"', startsAt: "2026-10-20T10:00:00Z", endsAt: "2026-10-20T12:00:00Z",
  venue: "Coimbatore, Hall A", location: "Coimbatore", reference: "CSC-REG-1", status: "confirmed", payment: "not_required", attendance: "not_attended",
  memberName: '=HYPERLINK("https://example.test")', createdAt: "2026-10-19T10:00:00Z",
};

beforeEach(() => { mocks.log.length = 0; mocks.full = true; mocks.list.mockReset(); mocks.list.mockResolvedValue({ ok: true, data: [row] }); });

describe("lists for spreadsheets", () => {
  it("never lets a cell run as a formula, and keeps dates and phone numbers readable", () => {
    expect(csvCell("\t-HYPERLINK(\"x\")")).toBe('"\'\t-HYPERLINK(""x"")"');
    expect(csvCell(null)).toBe('""');
    expect(csvPhone("9876543210")).toBe("(+91) 98765 43210");
    expect(csvPhone("+15558231801")).toBe("(+15558231801)");
    expect(csvPhone(null)).toBe("");
    expect(csvDateTime("2026-12-24T11:22:00Z")).toBe("2026-12-24 16:52");
    expect(csvDateTime("nonsense")).toBe("");
  });

  it("the attendance list is quoted, in plain words and in India time", async () => {
    const response = await GET();
    expect(response.headers.get("Content-Disposition")).toMatch(/^attachment; filename="CSC_Attendance_\d{4}-\d\d-\d\d\.csv"$/);
    const lines = (await response.text()).split("\r\n");
    expect(lines).toHaveLength(2);
    expect(lines[1]).toBe(`"Founders ""Connect""","2026-10-20 15:30","Coimbatore, Hall A","CSC-REG-1","'=HYPERLINK(""https://example.test"")","Confirmed","Free","Not checked in","2026-10-19 15:30"`);
    expect(mocks.log).toEqual([expect.objectContaining({ action: "export.attendance", after: { records: 1 } })]);
  });

  it("says so when the list could not be loaded, instead of handing out an empty file", async () => {
    mocks.list.mockResolvedValue({ ok: false, error: { message: "down" } });
    const response = await GET();
    expect(response.status).toBe(503);
    expect(response.headers.get("content-type")).toContain("json");
    expect(mocks.log).toEqual([]);
  });

  it("is refused for everyone else", async () => {
    mocks.full = false;
    expect((await GET()).status).toBe(403);
    expect(mocks.list).not.toHaveBeenCalled();
  });
});
