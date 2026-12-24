// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest, NextResponse } from "next/server";

const state = vi.hoisted(() => ({ allowed: true, saved: [] as unknown[], logged: [] as unknown[] }));
vi.mock("@/lib/admin/reserved-access", () => ({
  reservedAccess: async () => state.allowed ? { admin: { userId: "u" }, refusal: null } : { admin: null, refusal: NextResponse.json({ error: "reserved" }, { status: 403 }) },
  recordActivity: async (...args: unknown[]) => { state.logged.push(args); },
}));
vi.mock("@/lib/auth/http", async (original) => ({ ...(await original<object>()), isSafeOrigin: () => true }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ from: () => ({ upsert: async (row: unknown) => { state.saved.push(row); return { error: null }; }, delete: () => ({ eq: async () => { state.saved.push(null); return { error: null }; } }) }) }) }));

import { groupLink } from "@/lib/admin/team-group";
import { PUT } from "@/app/api/admin/team-group/route";

const CODE = "SampleCode1234567890ab";
const put = (link: string) => PUT(new NextRequest("https://csc.example/api/admin/team-group", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ link }) }));
beforeEach(() => { state.allowed = true; state.saved = []; state.logged = []; });

describe("team WhatsApp group", () => {
  it("accepts only invite links of WhatsApp groups, without the tracking part", () => {
    expect(groupLink(` https://chat.whatsapp.com/${CODE}?s=cl&p=i `)).toBe(`https://chat.whatsapp.com/${CODE}`);
    for (const wrong of ["", "https://wa.me/15558231801", `http://chat.whatsapp.com/${CODE}`, `https://chat.whatsapp.com.example.com/${CODE}`, `javascript:alert(1)//https://chat.whatsapp.com/${CODE}`]) expect(groupLink(wrong), wrong).toBeNull();
  });

  it("saves and removes the link, and keeps it out of the activity log", async () => {
    expect((await put(`https://chat.whatsapp.com/${CODE}?s=cl`)).status).toBe(200);
    expect(state.saved[0]).toMatchObject({ value: `https://chat.whatsapp.com/${CODE}`, updated_by: "u" });
    expect(JSON.stringify(state.logged)).not.toContain(CODE);
    expect((await put("")).status).toBe(200);
    expect(state.saved[1]).toBeNull();
  });

  it("refuses another address and everyone without the permission", async () => {
    expect((await put("https://example.com")).status).toBe(422);
    state.allowed = false;
    expect((await put(`https://chat.whatsapp.com/${CODE}`)).status).toBe(403);
    expect(state.saved).toEqual([]);
  });
});
