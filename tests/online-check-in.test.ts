// @vitest-environment node
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { CSC_MEETING_ROOM, meetingUrlOf } from "@/lib/events/google-meet";
import { buildEventPassQrPayload } from "@/lib/member/qr";
import { fakeAdmin, type Row, type Tables } from "./helpers/fake-admin";

/** Online check-in: a valid pass, at the right time, gets the private meeting link. Everybody else gets a clear reason. */
let tables: Tables;
let signedIn: { email: string; email_confirmed_at: string | null } | null;
const checkIn = vi.fn();
let allowed = true;
vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => fakeAdmin(tables, { rpc: { csc_attendee_self_check_in: (args) => checkIn(args) } }) }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ auth: { getUser: async () => ({ data: { user: signedIn } }) } }) }));
vi.mock("@/lib/rate-limit", async (original) => ({ ...(await original<typeof import("@/lib/rate-limit")>()), distributedRateLimit: async () => ({ allowed, retryAfter: 60 }) }));

import { POST } from "@/app/api/events/check-in/route";

const HOUR = 3_600_000;
const at = (offset: number) => new Date(Date.now() + offset).toISOString();
const TOKEN = "a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f90";
const event = (over: Row = {}): Row => ({
  id: "event-1", slug: "founder-call", title: "Founder Call", status: "published", cancelled_at: null, format: "online", admission: "free",
  starts_at: at(HOUR / 2), ends_at: at(2 * HOUR), settings: { onlineInfo: "https://meet.google.com/abc-defg-hij" }, maps_url: null, ...over,
});
const pass = (over: Row = {}): Row => ({ id: "pass-1", reference: "CSC-EVT-TEST9999", pass_token: TOKEN, attendee_name: "Sundar Raj", source_email: "sundar@example.test", status: "confirmed", payment: "not_required", event: event(), ...over });
const post = async (token: unknown) => {
  const response = await POST(new NextRequest("https://csc.example/api/events/check-in?test=1", { method: "POST", body: JSON.stringify({ token, isTest: true }) }));
  return { code: response.status, ...(await response.json()) };
};
beforeEach(() => {
  tables = { event_registrations: [pass()] };
  signedIn = null;
  allowed = true;
  checkIn.mockReset().mockReturnValue({ ok: true, already_checked_in: false });
});

describe("online check-in", () => {
  it.each([["the QR code", buildEventPassQrPayload(TOKEN)], ["the link of the pass", `https://csc.example/events/google-meet/check-in?token=${TOKEN}`], ["the pass reference", "csc-evt-test9999"]])("works with %s", async (_, text) => {
    expect(await post(text)).toMatchObject({ code: 200, ok: true, attendeeName: "Sundar Raj", reference: "CSC-EVT-TEST9999", eventTitle: "Founder Call", meetingUrl: "https://meet.google.com/abc-defg-hij", alreadyCheckedIn: false });
    expect(checkIn).toHaveBeenCalledWith(expect.objectContaining({ p_pass_token: TOKEN, p_verified_email: "sundar@example.test" }));
  });

  it("opens one hour before the session, with the real time of the event, and has no way around it", async () => {
    tables.event_registrations = [pass({ event: event({ starts_at: at(3 * HOUR), ends_at: at(5 * HOUR) }) })];
    const answer = await post(TOKEN);
    expect(answer).toMatchObject({ code: 425, status: "early", eventTitle: "Founder Call", eventSlug: "founder-call" });
    expect(Date.parse(answer.opensAt)).toBe(Date.parse(answer.startsAt) - HOUR);
    expect(answer).not.toHaveProperty("meetingUrl");
    expect(checkIn).not.toHaveBeenCalled();
  });

  it.each([
    ["is over", { starts_at: at(-3 * HOUR), ends_at: at(-1000) }, 410, "concluded"],
    ["was cancelled", { status: "archived", cancelled_at: at(-1000) }, 410, "cancelled"],
    ["takes place at a venue", { format: "offline" }, 409, "in_person_only"],
  ])("explains that the event %s", async (_, change, code, status) => {
    tables.event_registrations = [pass({ event: event(change) })];
    expect(await post(TOKEN)).toMatchObject({ code, ok: false, status });
    expect(checkIn).not.toHaveBeenCalled();
  });

  it("works for an event that is hidden from the website", async () => {
    tables.event_registrations = [pass({ event: event({ status: "archived" }) })];
    expect(await post(TOKEN)).toMatchObject({ code: 200 });
  });

  it("does not bring a cancelled registration back to life", async () => {
    tables.event_registrations = [pass({ status: "cancelled" })];
    expect(await post(TOKEN)).toMatchObject({ code: 410, status: "cancelled" });
    expect(tables.event_registrations[0].status).toBe("cancelled");
  });

  it("shows nothing about a person to somebody who only knows the email address", async () => {
    const answer = await post("sundar@example.test");
    expect(answer).toMatchObject({ code: 401, status: "sign_in" });
    expect(JSON.stringify(answer)).not.toMatch(/Sundar|CSC-EVT|Founder Call/);
    signedIn = { email: "somebody@example.test", email_confirmed_at: at(0) };
    expect(await post("sundar@example.test")).toMatchObject({ code: 401 });
    signedIn = { email: "sundar@example.test", email_confirmed_at: null };
    expect(await post("sundar@example.test")).toMatchObject({ code: 401 });
  });

  it("finds the session that is on now for the owner of the address", async () => {
    signedIn = { email: "Sundar@example.test", email_confirmed_at: at(0) };
    tables.event_registrations = [
      pass({ id: "old", event: event({ title: "Last month", starts_at: at(-800 * HOUR), ends_at: at(-798 * HOUR) }) }),
      pass({ id: "later", event: event({ title: "Next month", starts_at: at(800 * HOUR), ends_at: at(802 * HOUR) }) }),
      pass({ id: "now" }),
    ];
    expect(await post("sundar@example.test")).toMatchObject({ code: 200, eventTitle: "Founder Call" });
  });

  it("does not pretend that it worked when the attendance could not be recorded", async () => {
    checkIn.mockImplementation(() => { throw new Error("down"); });
    expect(await post(TOKEN)).toMatchObject({ code: 500, ok: false });
    checkIn.mockReturnValue({ ok: false, status: "payment", error: "Payment incomplete for this registration." });
    expect(await post(TOKEN)).toMatchObject({ code: 409, ok: false, error: "Payment incomplete for this registration." });
  });

  it("refuses anything else, and too many attempts", async () => {
    expect(await post("hello")).toMatchObject({ code: 422, ok: false });
    expect(await post("f".repeat(64))).toMatchObject({ code: 404, ok: false });
    allowed = false;
    expect(await post(TOKEN)).toMatchObject({ code: 429, ok: false });
  });
});

describe("the meeting link", () => {
  it("is the one of the event, or the community's own room", () => {
    expect(meetingUrlOf({ settings: { onlineInfo: " https://meet.google.com/abc " } })).toBe("https://meet.google.com/abc");
    expect(meetingUrlOf({ settings: {}, maps_url: "https://meet.google.com/xyz" })).toBe("https://meet.google.com/xyz");
    expect(meetingUrlOf({ settings: { onlineInfo: "javascript:alert(1)" }, maps_url: "https://maps.example/venue" })).toBe(CSC_MEETING_ROOM);
  });
});
