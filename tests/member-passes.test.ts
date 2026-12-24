// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fakeAdmin, type Row, type Tables } from "./helpers/fake-admin";

/** A pass belongs to the person who registered. Whether there is a membership makes no difference, before or after claiming it. */
let tables: Tables;
let failing: Set<string>;
let user: { id: string; email: string | null; user_metadata: Row } | null;
vi.mock("server-only", () => ({}));
vi.mock("react", async (original) => ({ ...(await original<typeof import("react")>()), cache: (fn: unknown) => fn }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => fakeAdmin(tables, { failing }) }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => fakeAdmin(tables, { failing }) }));
vi.mock("@/lib/services/member/context", () => ({ getMemberContext: async () => (user ? { mode: "live", user } : { mode: "closed", user: null }) }));

import { memberServices } from "@/lib/services/member/services";

const TOKEN = "a".repeat(64);
const EVENTS = { title: "Founders Evening", cover_image: null, starts_at: "2027-01-10T10:00:00Z", ends_at: "2027-01-10T13:00:00Z", venue: "TICEL Bio Park", location: "Coimbatore", format: "offline" };
const pass = (over: Row = {}): Row => ({
  id: "pass-1", event_id: "event-1", user_id: null, attendee_name: "Priya Sharma", reference: "CSC-EVT-1", pass_token: TOKEN, status: "confirmed", payment: "paid", attendance: "not_attended",
  source: "platform", source_email: "priya@example.test", paid_registration_id: "booking-1", source_parent_registration_id: null, created_at: "2026-12-20", events: EVENTS, ...over,
});
const booking = (over: Row = {}): Row => ({ id: "booking-1", user_id: null, email: "priya@example.test", whatsapp: "+919876543210", member_registration_id: "pass-1", ...over });
const names = async () => {
  const result = await memberServices.listRegistrations();
  return result.ok ? result.data.map((item) => item.memberName) : result.error.message;
};

beforeEach(() => {
  failing = new Set();
  user = { id: "priya", email: "Priya@Example.test", user_metadata: {} };
  tables = { event_registrations: [pass()], paid_event_registrations: [booking()], memberships: [], profiles: [{ id: "priya", full_name: "Priya S", portrait_path: "portraits/priya.webp" }], event_registration_import_metadata: [] };
});

describe("a person who registered before getting a membership", () => {
  const show = async () => {
    const result = await memberServices.getPass("pass-1");
    return result.ok ? result.data : result.error.message;
  };

  it("sees the pass after the first sign-in, without any membership", async () => {
    expect(await names()).toEqual(["Priya Sharma"]);
    expect(await show()).toMatchObject({ eventTitle: "Founders Evening", memberName: "Priya Sharma", reference: "CSC-EVT-1", verificationToken: TOKEN, email: "priya@example.test", hasOnlineCheckIn: false });
  });

  it.each(["pending_verification", "active", "rejected"])("sees the same pass while the membership is %s", async (status) => {
    const before = await show();
    tables.memberships = [{ user_id: "priya", status }];
    expect(await show()).toEqual(before);
  });

  it("keeps the pass when the email address of the account changes later", async () => {
    await show();
    expect(tables.event_registrations[0].user_id).toBe("priya");
    expect(tables.paid_event_registrations[0].user_id).toBe("priya");
    user = { id: "priya", email: "new@example.test", user_metadata: {} };
    expect(await show()).toMatchObject({ reference: "CSC-EVT-1" });
  });
});

describe("a group booking", () => {
  beforeEach(() => {
    tables.event_registrations.push(pass({ id: "pass-2", attendee_name: "Arun Kumar", source_email: "arun@example.test", reference: "CSC-EVT-2", pass_token: "b".repeat(64) }));
  });

  it("shows the person who booked every pass, and does not take the others' passes away from them", async () => {
    expect(await names()).toEqual(["Priya Sharma", "Arun Kumar"]);
    expect(await memberServices.getPass("pass-2")).toMatchObject({ ok: true, data: { memberName: "Arun Kumar" } });
    expect(tables.event_registrations[1].user_id).toBeNull();
  });

  it("shows everybody else only the own pass", async () => {
    user = { id: "arun", email: "arun@example.test", user_metadata: {} };
    expect(await names()).toEqual(["Arun Kumar"]);
    expect(await memberServices.getPass("pass-1")).toMatchObject({ ok: false });
  });

  it("puts the photo of the signed-in person only on the own pass", async () => {
    expect(await memberServices.getPass("pass-1")).toMatchObject({ data: { avatarUrl: "/api/member/portrait" } });
    expect(await memberServices.getPass("pass-2")).toMatchObject({ data: { avatarUrl: undefined } });
    user = { id: "arun", email: "arun@example.test", user_metadata: { avatar_url: "https://lh3.example/photo" } };
    expect(await memberServices.getPass("pass-2")).toMatchObject({ data: { avatarUrl: "/api/member/avatar" } });
  });
});

describe("a pass that cannot be shown", () => {
  it("is never shown to anybody else", async () => {
    user = { id: "stranger", email: "stranger@example.test", user_metadata: {} };
    expect(await names()).toEqual([]);
    expect(await memberServices.getPass("pass-1")).toMatchObject({ ok: false, error: { message: expect.stringContaining("does not belong to the account") } });
    expect(tables.event_registrations[0].user_id).toBeNull();
    user = null;
    expect(await memberServices.getPass("pass-1")).toMatchObject({ ok: false });
  });

  it("is explained while the registration waits, or when it was cancelled", async () => {
    tables.event_registrations = [pass({ status: "pending_review", payment: "pending" })];
    expect(await memberServices.getPass("pass-1")).toMatchObject({ ok: false, error: { message: expect.stringContaining("once a registration is confirmed") } });
  });

  it("is reported as a loading problem, not as 'no registrations', when the database does not answer", async () => {
    failing.add("event_registrations");
    expect(await names()).toMatch(/could not be loaded/);
  });
});

describe("an event without a venue", () => {
  it("is not called an online event", async () => {
    tables.event_registrations = [pass({ events: { ...EVENTS, venue: null, location: "" } })];
    const result = await memberServices.listRegistrations();
    expect(JSON.stringify(result)).not.toMatch(/online/i);
    tables.event_registrations = [pass({ events: { ...EVENTS, format: "online", venue: null, location: "" } })];
    expect(await memberServices.getPass("pass-1")).toMatchObject({ data: { hasOnlineCheckIn: true, location: "Online via Google Meet" } });
  });
});
