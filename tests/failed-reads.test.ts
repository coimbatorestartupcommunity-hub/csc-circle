// @vitest-environment node
/** A database that does not answer for a moment must never look like "there is nothing". */
import crypto from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fakeAdmin, type Row, type Tables } from "./helpers/fake-admin";

const m = vi.hoisted(() => ({ email: vi.fn(), whatsapp: vi.fn(), schedule: vi.fn(), activity: vi.fn(), rpc: {} as Record<string, (args: Record<string, unknown>) => unknown> }));
const db: Tables = {};
const failing = new Set<string>();
const client = () => fakeAdmin(db, { failing, rpc: m.rpc });

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => client() }));
vi.mock("@/lib/supabase/submissions", () => ({ createSubmissionClient: () => client() }));
vi.mock("@/lib/notifications/config", () => ({ emailConfiguration: () => ({ enabled: true, admins: ["team@example.com"], base: "https://csc.test", support: "team@example.com" }), validEmail: (value: string) => /@/.test(value) }));
vi.mock("@/lib/notifications/email", () => ({ sendCommunityEmail: m.email, usesResend: () => true }));
vi.mock("@/lib/notifications/whatsapp-outbox", () => ({ enqueueWhatsAppNotification: m.whatsapp }));
vi.mock("@/lib/notifications/schedule", () => ({ scheduleNotificationDelivery: m.schedule }));
vi.mock("@/lib/finance/payer-documents", () => ({ buildPayerAttachments: async () => [] }));
vi.mock("@/lib/services/system-settings", () => ({ getSubsystemMaintenanceConfig: async () => ({}) }));
vi.mock("@/lib/payments/fulfillment", () => ({ confirmPaidOrder: vi.fn(), queueTicketEmails: vi.fn() }));
vi.mock("@/lib/services/team-alerts", () => ({ dispatchTeamWhatsAppAlert: async () => undefined }));
vi.mock("@/lib/rate-limit", () => ({ distributedRateLimit: async () => ({ allowed: true }), clientIp: () => "127.0.0.1" }));
vi.mock("@/lib/admin/reserved-access", () => ({ recordActivity: m.activity }));
vi.mock("@/lib/admin/gate", () => ({ getAdminContext: async () => ({ mode: "live", userId: "admin", permissions: new Set(["registrations.approve"]) }), can: (ctx: { permissions: Set<string> }, permission: string) => ctx.permissions.has(permission) }));

import { dataOrNull, fail, ok } from "@/types/member";
import { read, readAll, readCount } from "@/lib/supabase/read";
import { fromIstInput, toIstInput } from "@/lib/time";

const EVENT = "11111111-1111-4111-8111-111111111111";
const soon = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString();
const pass = (id: string, email: string, more: Row = {}): Row => ({ id, event_id: EVENT, status: "confirmed", payment: "paid", reference: `CSC-EVT-${id.toUpperCase()}`, pass_token: "a".repeat(64), attendee_name: id, source_email: email, user_id: null, source: "platform", source_parent_registration_id: null, paid_registration_id: "booking", ...more });

beforeEach(() => {
  vi.clearAllMocks();
  failing.clear();
  for (const table of Object.keys(db)) delete db[table];
  for (const name of Object.keys(m.rpc)) delete m.rpc[name];
  db.events = [{ id: EVENT, title: "Founders Meet", slug: "founders-meet", status: "published", admission: "paid", starts_at: soon(5), ends_at: soon(6), cancelled_at: null, format: "offline", venue: "CODISSIA", location: "Coimbatore" }];
});

describe("reading helpers", () => {
  it("return the data, and throw when the read failed", async () => {
    db.rows = [{ id: "1" }];
    expect(await read(client().from("rows").select("*"))).toMatchObject([{ id: "1" }]);
    expect(await readCount(client().from("rows").select("id", { count: "exact", head: true }))).toBe(1);
    failing.add("rows");
    await expect(read(client().from("rows").select("*"))).rejects.toThrow("could not be read");
    await expect(readCount(client().from("rows").select("id", { count: "exact", head: true }))).rejects.toThrow();
  });
  it("read a list that is longer than one answer of the database", async () => {
    db.rows = Array.from({ length: 2_000 }, (_, i) => ({ id: String(i) }));
    expect(await readAll<Row>((from, to) => client().from("rows").select("*").range(from, to))).toHaveLength(2_000);
  });
  it("tell a page the difference between nothing there and not readable", () => {
    expect(dataOrNull(ok(1))).toBe(1);
    expect(dataOrNull(fail("not_found", "Profile not found."))).toBeNull();
    expect(() => dataOrNull(fail("unknown", "Could not load your profile."))).toThrow();
  });
});

describe("a payment report from Cashfree", () => {
  const send = async () => {
    process.env.CASHFREE_SECRET_KEY = "cfsk_ma_test_unit";
    const body = JSON.stringify({ type: "PAYMENT_SUCCESS_WEBHOOK", data: { order: { order_id: "CSC-ORD-ABCDEF123456" } } });
    const signature = crypto.createHmac("sha256", "cfsk_ma_test_unit").update(`1796445331000${body}`).digest("base64");
    const { POST } = await import("@/app/api/webhooks/cashfree/route");
    const { NextRequest } = await import("next/server");
    return POST(new NextRequest("https://csc.test/api/webhooks/cashfree", { method: "POST", body, headers: { "x-webhook-signature": signature, "x-webhook-timestamp": "1796445331000" } }));
  };
  it("is asked for again when the order cannot be read, and closed only when the order is really unknown", async () => {
    failing.add("event_payment_orders");
    expect((await send()).status).toBe(503);
    expect(db.cashfree_webhook_events[0].processed).not.toBe(true);
    failing.clear();
    const res = await send();
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ unmatched: true });
  });
});

describe("the ticket email", () => {
  const finished: string[][] = [];
  beforeEach(() => {
    finished.length = 0;
    const job = { id: "job", lease_id: "lease", template_key: "EventConfirmed", related_record_type: "event_registrations", related_record_id: "asha", recipient: "asha@example.com", recipient_user_id: null, audience: "member", payload: {} };
    Object.assign(m.rpc, {
      csc_claim_notifications: () => [job],
      csc_finish_notification: (args: Record<string, unknown>) => { finished.push([String(args.outcome), String(args.code)]); return null; },
      csc_email_budget_available: () => true, csc_begin_email_delivery: () => true, csc_finish_email_delivery: () => true, csc_release_notification_dispatch: () => null,
    });
    m.email.mockResolvedValue({ accepted: ["asha@example.com"] });
    db.event_registrations = [pass("asha", "asha@example.com")];
    db.paid_event_registrations = [{ id: "booking", email: "payer@example.com", whatsapp: "", member_registration_id: "payer" }];
  });
  it("carries the QR code and goes to the person's own address", async () => {
    const { dispatchNotifications } = await import("@/lib/notifications/dispatcher");
    await dispatchNotifications(1);
    expect(finished).toEqual([["sent", ""]]);
    expect(m.email.mock.calls[0][0].to).toBe("asha@example.com");
    expect(m.email.mock.calls[0][0].attachments[0].contentType).toBe("image/png");
  });
  it.each(["event_registrations", "events", "paid_event_registrations"])("waits and is tried again when %s cannot be read", async (table) => {
    failing.add(table);
    const { dispatchNotifications } = await import("@/lib/notifications/dispatcher");
    await dispatchNotifications(1);
    expect(m.email).not.toHaveBeenCalled();
    expect(finished).toEqual([["failed_retryable", "DATABASE_UNAVAILABLE"]]);
  });
});

it("messages nobody about a collaboration when the consent cannot be read", async () => {
  db.event_registrations = [pass("asha", "asha@example.com", { attendance: "checked_in", user_id: "u1" })];
  db.profiles = [{ id: "u1", full_name: "Asha Kumar", whatsapp: "9876543210" }];
  failing.add("paid_event_registrations");
  const { notifyAttendeesOfCollaboration } = await import("@/lib/notifications/collaboration-published");
  await expect(notifyAttendeesOfCollaboration({ id: "c", slug: "s", title: "T", eventId: EVENT })).rejects.toThrow();
  expect(m.whatsapp).not.toHaveBeenCalled();
});

describe("sending all passes again", () => {
  const post = async (method = "POST", headers: Record<string, string> = {}) => {
    const { POST } = await import("@/app/api/admin/events/[eventId]/resend-all-passes/route");
    return POST(new Request(`https://csc.test/api/admin/events/${EVENT}/resend-all-passes`, { method, headers }), { params: Promise.resolve({ eventId: EVENT }) });
  };
  beforeEach(() => { db.event_registrations = [pass("payer", "payer@example.com"), pass("asha", "asha@example.com")]; });

  it("leaves everybody's own address as it is", async () => {
    m.rpc.csc_resend_event_pass = () => true;
    const res = await post();
    expect(res.status).toBe(200);
    expect((await res.json()).message).toBe("2 passes are being sent by email.");
    expect(db.event_registrations.map((row) => row.source_email)).toEqual(["payer@example.com", "asha@example.com"]);
    expect(m.activity).toHaveBeenCalledWith(expect.anything(), "event.passes_resent", expect.anything(), { passes: 2 });
  });
  it("does not claim success when nothing was sent, and says how many were left out", async () => {
    m.rpc.csc_resend_event_pass = () => false;
    expect((await post()).status).toBe(409);
    m.rpc.csc_resend_event_pass = (args) => args.p_registration_id === "asha";
    expect((await (await post()).json()).message).toMatch(/^1 of 2 passes/);
  });
  it("cannot be started from another website or by opening a link", async () => {
    m.rpc.csc_resend_event_pass = vi.fn(() => true);
    expect((await post("POST", { origin: "https://evil.example" })).status).toBe(403);
    expect(await import("@/app/api/admin/events/[eventId]/resend-all-passes/route")).not.toHaveProperty("GET");
    expect(m.rpc.csc_resend_event_pass).not.toHaveBeenCalled();
  });
});

describe("date and time inputs", () => {
  it("mean Indian time and come back unchanged after saving", () => {
    expect(fromIstInput("2026-12-29T18:00")).toBe(Date.UTC(2026, 11, 29, 12, 30));
    expect(toIstInput(fromIstInput("2026-12-29T18:00"))).toBe("2026-12-29T18:00");
    expect(toIstInput("2026-12-31T20:00:00Z")).toBe("2027-01-01T01:30");
    for (const empty of [null, undefined, "", "not a date"]) expect(toIstInput(empty)).toBe("");
  });
});

describe("the event pass on WhatsApp", () => {
  it("is found by the number of the booking, and a failed lookup is not answered with 'no pass'", async () => {
    db.paid_event_registrations = [{ id: "booking", whatsapp: "+91 98765 43210" }];
    db.event_registrations = [pass("asha", "asha@example.com")];
    m.rpc.csc_accounts_for_phone = () => [];
    const { findEventPassForPhone } = await import("@/lib/services/whatsapp-event-pass");
    expect(await findEventPassForPhone("919876543210")).toMatchObject({ eventTitle: "Founders Meet", attendeeName: "asha" });
    expect(await findEventPassForPhone("919876500000")).toBeNull();
    failing.add("event_registrations");
    expect(await findEventPassForPhone("919876543210")).toBe("unreadable");
  });
});
