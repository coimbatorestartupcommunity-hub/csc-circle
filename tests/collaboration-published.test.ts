// @vitest-environment node
import { beforeEach, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ rows: {} as Record<string, unknown[]>, send: vi.fn(async (_: unknown) => ({ success: true, delivered: true })), paused: false }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/notifications/whatsapp-outbox", () => ({ enqueueWhatsAppNotification: m.send }));
vi.mock("@/lib/services/system-settings", () => ({ getSubsystemMaintenanceConfig: async () => ({ messagingAutomations: { paused: m.paused } }) }));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: (table: string) => {
      const result = { data: m.rows[table] ?? [], error: null };
      const chain: Record<string, unknown> = { then: (ok: (v: unknown) => unknown) => Promise.resolve(result).then(ok) };
      for (const k of ["select", "eq", "in"]) chain[k] = () => chain;
      return chain;
    },
  }),
}));
import { notifyAttendeesOfCollaboration } from "@/lib/notifications/collaboration-published";

const input = { id: "c1", slug: "she-connects", title: "She Connects", eventId: "e1" };
beforeEach(() => {
  m.send.mockClear();
  m.paused = false;
  m.rows = {
    event_registrations: [
      { attendee_name: "S Vikash", user_id: "u1", paid_registration_id: "p1" },
      { attendee_name: "S Vikash", user_id: "u1", paid_registration_id: null },
      { attendee_name: "Priya Sharma", user_id: null, paid_registration_id: "p2" },
      { attendee_name: "No Phone", user_id: null, paid_registration_id: null },
    ],
    paid_event_registrations: [
      { id: "p1", whatsapp: "+91 98765 43210", consent_contact: true },
      { id: "p2", whatsapp: "9123456780", consent_contact: false },
    ],
    profiles: [{ id: "u1", full_name: "S Vikash", whatsapp: "9876543210" }],
  };
});

it("tells each attendee once, with the full name and the page link", async () => {
  expect(await notifyAttendeesOfCollaboration(input)).toBe(1);
  expect(m.send).toHaveBeenCalledTimes(1);
  expect(m.send.mock.calls[0][0]).toMatchObject({
    templateName: "csc_event_recap",
    templateVariables: ["S Vikash", "She Connects"],
    templateButtonParameter: "she-connects",
    idempotencyKey: "collaboration-c1-919876543210",
    text: expect.stringContaining("/collaborations/she-connects"),
  });
});
it("sends nothing while WhatsApp automation is paused", async () => {
  m.paused = true;
  expect(await notifyAttendeesOfCollaboration(input)).toBe(0);
  expect(m.send).not.toHaveBeenCalled();
});
