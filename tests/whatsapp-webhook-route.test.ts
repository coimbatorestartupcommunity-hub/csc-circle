// @vitest-environment node
import { createHmac } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  pending: [] as Promise<unknown>[],
  saved: new Set<string>(),
  updates: [] as Array<{ values: Record<string, unknown>; filters: unknown[][] }>,
  route: vi.fn(),
  typing: vi.fn(),
  paused: vi.fn(),
  botPaused: false,
  recentMessages: 1,
}));

vi.mock("server-only", () => ({}));
vi.mock("next/server", async (orig) => ({
  ...(await orig<typeof import("next/server")>()),
  after: (work: () => Promise<unknown>) => void m.pending.push(work()),
}));
vi.mock("@/lib/whatsapp/sending", () => ({ WHATSAPP_SENDING_ENABLED: true }));
vi.mock("@/lib/whatsapp/pause", () => ({ isWhatsAppPaused: m.paused }));
vi.mock("@/lib/services/whatsapp-gateway", () => ({ showTyping: m.typing }));
vi.mock("@/lib/services/whatsapp-inbound-router", () => ({ routeInboundWhatsAppMessage: m.route }));
vi.mock("@/lib/services/system-settings", () => ({ getSubsystemMaintenanceConfig: async () => ({ whatsappBot: { paused: m.botPaused } }) }));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: () => ({
      insert: async (row: { idempotency_key: string }) => {
        if (m.saved.has(row.idempotency_key)) return { error: { code: "23505" } };
        m.saved.add(row.idempotency_key);
        return { error: null };
      },
      select: () => {
        const chain = { eq: () => chain, gte: async () => ({ count: m.recentMessages, error: null }) };
        return chain;
      },
      update: (values: Record<string, unknown>) => {
        const entry = { values, filters: [] as unknown[][] };
        m.updates.push(entry);
        const chain = { eq: (...f: unknown[]) => (entry.filters.push(f), chain), then: (ok: (v: { error: null }) => unknown) => Promise.resolve({ error: null }).then(ok) };
        return chain;
      },
    }),
  }),
}));

import { GET, POST } from "@/app/api/webhooks/whatsapp/route";

const SECRET = "test-app-secret";
const NUMBER_ID = "111222333";

function payload(value: Record<string, unknown>, numberId = NUMBER_ID) {
  return JSON.stringify({ object: "whatsapp_business_account", entry: [{ changes: [{ value: { metadata: { phone_number_id: numberId }, ...value } }] }] });
}
async function send(body: string, signature = `sha256=${createHmac("sha256", SECRET).update(body).digest("hex")}`) {
  const res = await POST(new Request("http://localhost/api/webhooks/whatsapp", { method: "POST", headers: { "x-hub-signature-256": signature }, body }));
  await Promise.all(m.pending.splice(0));
  return res;
}
const text = (id: string, body = "hello") => ({ messages: [{ id, from: "919876543210", type: "text", text: { body } }] });

beforeEach(() => {
  vi.clearAllMocks();
  m.saved.clear();
  m.updates.length = 0;
  m.botPaused = false;
  m.recentMessages = 1;
  m.paused.mockResolvedValue(false);
  vi.stubEnv("META_APP_SECRET", SECRET);
  vi.stubEnv("WHATSAPP_PHONE_NUMBER_ID", NUMBER_ID);
  vi.stubEnv("WHATSAPP_VERIFY_TOKEN", "verify-me");
});
afterEach(() => vi.unstubAllEnvs());

describe("Meta WhatsApp webhook", () => {
  it("answers a signed message once, even when Meta delivers it twice", async () => {
    expect((await send(payload(text("wamid.1")))).status).toBe(200);
    expect((await send(payload(text("wamid.1")))).status).toBe(200);
    expect(m.route).toHaveBeenCalledTimes(1);
    expect(m.route).toHaveBeenCalledWith(expect.objectContaining({ phone: "919876543210", text: "hello", messageId: "wamid.1", isMedia: false }));
  });

  it("rejects a request that Meta did not sign, or when no secret is set", async () => {
    const body = payload(text("wamid.2"));
    expect((await send(body, "sha256=0000")).status).toBe(401);
    vi.stubEnv("META_APP_SECRET", "");
    expect((await send(body)).status).toBe(401);
    expect(m.route).not.toHaveBeenCalled();
  });

  it("ignores messages for another number and reactions", async () => {
    await send(payload(text("wamid.3"), "999"));
    await send(payload({ messages: [{ id: "wamid.4", from: "919876543210", type: "reaction" }] }));
    expect(m.route).not.toHaveBeenCalled();
  });

  it("stays silent while WhatsApp or the assistant is paused, but keeps the message", async () => {
    m.paused.mockResolvedValue(true);
    await send(payload(text("wamid.5")));
    m.paused.mockResolvedValue(false);
    m.botPaused = true;
    await send(payload(text("wamid.6")));
    expect(m.route).not.toHaveBeenCalled();
    expect(m.saved.size).toBe(2);
  });

  it("answers a person whose WhatsApp username hides the phone number", async () => {
    await send(payload({ messages: [{ id: "wamid.u1", from_user_id: "IN.13491208655302741918", type: "text", text: { body: "Hi" } }] }));
    expect(m.route).toHaveBeenCalledWith(expect.objectContaining({ phone: "IN.13491208655302741918", text: "Hi" }));
  });

  it("does not answer a number that floods the line", async () => {
    m.recentMessages = 31;
    await send(payload(text("wamid.flood")));
    expect(m.route).not.toHaveBeenCalled();
  });

  it("marks a photo without text as media", async () => {
    await send(payload({ messages: [{ id: "wamid.7", from: "919876543210", type: "image", image: {} }] }));
    expect(m.route).toHaveBeenCalledWith(expect.objectContaining({ isMedia: true, text: "" }));
  });

  it("saves delivery results with the reason for a failure", async () => {
    await send(payload({ statuses: [{ id: "wamid.8", status: "read" }, { id: "wamid.9", status: "failed", errors: [{ code: 131047, message: "Re-engagement message" }] }] }));
    expect(m.updates[0]).toMatchObject({ values: { status: "delivered" }, filters: [["openwa_message_id", "wamid.8"]] });
    expect(m.updates[1].values).toMatchObject({ status: "failed", last_error_message: "Re-engagement message", last_error_code: "131047" });
  });

  it("completes Meta's address check only with the right token", async () => {
    const url = (token: string) => new Request(`http://localhost/api/webhooks/whatsapp?hub.mode=subscribe&hub.challenge=42&hub.verify_token=${token}`);
    const ok = await GET(url("verify-me"));
    expect(ok.status).toBe(200);
    expect(await ok.text()).toBe("42");
    expect((await GET(url("wrong"))).status).toBe(403);
  });
});
