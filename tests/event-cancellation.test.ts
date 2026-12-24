import { beforeEach, describe, expect, it, vi } from "vitest";

const EVENT_ID = "11111111-1111-4111-8111-111111111111";
const state = { rpcError: null as null | { message: string }, rpcCalls: 0, audits: [] as Record<string, unknown>[] };

vi.mock("server-only", () => ({}));
vi.mock("next/server", async (original) => ({ ...(await original<typeof import("next/server")>()), after: (work: () => unknown) => { void work(); } }));
const closeOrdersOfEvent = vi.hoisted(() => vi.fn(async () => undefined));
vi.mock("@/lib/payments/cashfree-orders", () => ({ closeOrdersOfEvent }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), revalidateTag: vi.fn() }));
vi.mock("@/lib/redis/cache", () => ({ invalidatePublicContent: vi.fn(async () => undefined) }));
vi.mock("@/lib/notifications/schedule", () => ({ scheduleNotificationDelivery: vi.fn() }));
vi.mock("@/lib/admin/gate", () => ({ getAdminContext: vi.fn(), can: (ctx: { permissions: Set<string> }, p: string) => ctx.permissions.has(p) }));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: (table: string) => table === "audit_logs"
      ? { insert: async (row: Record<string, unknown>) => { state.audits.push(row); return { error: null }; } }
      : { select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { id: EVENT_ID, slug: "meet", title: "Founders Meet", status: "published" }, error: null }) }) }) },
    rpc: async () => { state.rpcCalls++; return state.rpcError ? { data: null, error: state.rpcError } : { data: 3, error: null }; },
  }),
}));

import { getAdminContext } from "@/lib/admin/gate";
import { scheduleNotificationDelivery } from "@/lib/notifications/schedule";
import { belongsOnWhatsApp } from "../src/lib/notifications/dispatcher";
import { buildEventCancelledMessage, buildEventUpdatedMessage } from "../src/lib/notifications/whatsapp-event-messages";
import { POST } from "../src/app/api/admin/events/[eventId]/cancel/route";

const call = (confirmTitle: string, origin = "https://csc.test") =>
  POST(new Request("https://csc.test/api/admin/events/x/cancel", { method: "POST", headers: { "Content-Type": "application/json", origin, host: "csc.test" }, body: JSON.stringify({ confirmTitle }) }), { params: Promise.resolve({ eventId: EVENT_ID }) });
const as = (perms: string[]) => vi.mocked(getAdminContext).mockResolvedValue({ mode: "live", userId: "u1", roles: ["admin"], permissions: new Set(perms) } as never);

describe("cancel an event", () => {
  beforeEach(() => { state.rpcError = null; state.rpcCalls = 0; state.audits = []; vi.clearAllMocks(); as(["events.publish"]); });

  it("cancels, records it and starts the messages", async () => {
    const res = await call("Founders Meet");
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ ok: true, registrations: 3 });
    expect(state.audits).toHaveLength(1);
    expect(scheduleNotificationDelivery).toHaveBeenCalledTimes(1);
    // Nobody may pay for a cancelled event any more.
    expect(closeOrdersOfEvent).toHaveBeenCalledWith(expect.anything(), EVENT_ID);
  });
  it("changes nothing when the name does not match, the person may not, or the request is from elsewhere", async () => {
    expect((await call("Other Meet")).status).toBe(422);
    expect((await call("Founders Meet", "https://evil.test")).status).toBe(403);
    as([]);
    expect((await call("Founders Meet")).status).toBe(403);
    expect(state.rpcCalls).toBe(0);
  });
  it.each([["event already cancelled", 409], ["event already over", 409], ["connection reset", 500]])("reports '%s' as a failure and sends nothing", async (message, status) => {
    state.rpcError = { message };
    const res = await call("Founders Meet");
    expect(res.status).toBe(status);
    expect((await res.json()).error).toBeTruthy();
    expect(scheduleNotificationDelivery).not.toHaveBeenCalled();
    expect(state.audits).toHaveLength(0);
  });
});

describe("which event notices go to WhatsApp", () => {
  it("sends date and venue changes to confirmed attendees only", () => {
    expect(belongsOnWhatsApp("EventUpdated", { scheduleOrVenueChanged: true, confirmed: true })).toBe(true);
    expect(belongsOnWhatsApp("EventUpdated", { scheduleOrVenueChanged: false, confirmed: true })).toBe(false);
    expect(belongsOnWhatsApp("EventUpdated", { scheduleOrVenueChanged: true, confirmed: false })).toBe(false);
  });
  it("sends a cancellation only when the whole event is cancelled", () => {
    expect(belongsOnWhatsApp("EventCancelled", { eventCancelled: true })).toBe(true);
    expect(belongsOnWhatsApp("EventCancelled", {})).toBe(false);
    expect(belongsOnWhatsApp("EventRSVPReceived", {})).toBe(false);
  });
  it("uses the words of the templates, the full name, and no dashes", () => {
    const input = { name: "S. Priya Raman", eventTitle: "Founders Meet", dateRange: "Sat, 9 Jan 2027", venue: "The Living Room" };
    const updated = buildEventUpdatedMessage(input);
    const cancelled = buildEventCancelledMessage(input);
    expect(updated).toContain("Hello *S. Priya Raman*, the details of *Founders Meet* have changed. Please note the new details.\n\n📅 *Date and time:* Sat, 9 Jan 2027\n📍 *Venue:* The Living Room\n\nYour registration and entry pass remain valid.");
    expect(cancelled).toContain("we are sorry to tell you that *Founders Meet*, planned for Sat, 9 Jan 2027, has been *cancelled*.");
    expect(cancelled).toContain("refunded to the original payment method");
    for (const text of [updated, cancelled]) { expect(text).not.toMatch(/[—–<>]/); expect(text).toContain("*Coimbatore Startup Community*"); }
  });
});
