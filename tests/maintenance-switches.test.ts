// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/redis/client", () => ({ getRedisClient: () => null, withRedisTimeout: async (p: Promise<unknown>) => p }));
vi.mock("@/lib/whatsapp/sending", () => ({ WHATSAPP_SENDING_ENABLED: true }));
const gateway = vi.hoisted(() => ({
  sendWhatsAppTextMessage: vi.fn(async () => ({ success: true, messageId: "m1" })),
  sendWhatsAppTemplate: vi.fn(async () => ({ success: true, messageId: "m2" })),
  isTemplateApproved: vi.fn(async () => true),
}));
vi.mock("@/lib/services/whatsapp-gateway", () => gateway);
const state = { config: {} as Record<string, unknown>, updates: [] as Record<string, unknown>[] };
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: (table: string) =>
      table === "content_blocks"
        ? { select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { value: JSON.stringify(state.config) }, error: null }) }) }) }
        : {
            insert: () => ({ select: () => ({ single: async () => ({ data: { id: "o1" }, error: null }) }) }),
            update: (values: Record<string, unknown>) => { state.updates.push(values); return { eq: async () => ({ error: null }) }; },
          },
  }),
}));

import { mayOpen, navGroups } from "@/components/admin/admin-nav";
import { roleHasPermission } from "@/lib/admin/permissions";
import { enqueueWhatsAppNotification } from "@/lib/notifications/whatsapp-outbox";
import { bookingPauseReason } from "@/lib/services/system-settings";

const pause = (...keys: string[]) => {
  state.config = Object.fromEntries(["payments", "eventRegistrations", "idCardGeneration", "whatsappBot", "whatsappOutbound", "messagingAutomations"].map((key) => [key, { paused: keys.includes(key), reason: `${key} is paused.`, updatedAt: "2026-12-24T00:00:00Z" }]));
};
const send = (messageType: string) => enqueueWhatsAppNotification({ recipientPhone: "+919876500001", text: "Hello", messageType, chatOpen: true });

beforeEach(() => { state.updates = []; vi.clearAllMocks(); pause(); });

describe("the maintenance switches", () => {
  it("stop bookings: all of them, or only paid ones", async () => {
    expect([await bookingPauseReason("free"), await bookingPauseReason("paid")]).toEqual([null, null]);
    pause("payments");
    expect([await bookingPauseReason("free"), await bookingPauseReason("paid")]).toEqual([null, "payments is paused."]);
    pause("eventRegistrations");
    expect([await bookingPauseReason("free"), await bookingPauseReason("paid")]).toEqual(["eventRegistrations is paused.", "eventRegistrations is paused."]);
  });

  it("stop messages that CSC sends, but not codes and answers a person waits for", async () => {
    expect((await send("EventConfirmed")).delivered).toBe(true);
    pause("whatsappOutbound");
    const stopped = await send("EventConfirmed");
    expect(stopped).toMatchObject({ delivered: false, code: "PAUSED" });
    expect(state.updates.at(-1)).toMatchObject({ status: "cancelled" });
    expect((await send("phone_login_otp")).delivered).toBe(true);
    expect((await send("support_reply")).delivered).toBe(true);
    expect(gateway.sendWhatsAppTextMessage).toHaveBeenCalledTimes(3);
  });
});

describe("the admin menu", () => {
  it("lists every page once, and each one can be opened by at least one role", () => {
    const items = navGroups.flatMap((group) => group.items);
    expect(new Set(items.map((item) => item.href)).size).toBe(items.length);
    for (const item of items) expect(mayOpen(item, (permission) => roleHasPermission("super_admin", permission)), item.label).toBe(true);
    const checkIn = items.filter((item) => mayOpen(item, (permission) => roleHasPermission("checkin_staff", permission))).map((item) => item.label);
    expect(checkIn).toEqual(["Dashboard", "Check-in"]);
  });
});
