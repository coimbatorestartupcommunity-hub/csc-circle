// @vitest-environment node
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const admin = vi.hoisted(() => vi.fn(() => { throw new Error("no lookup is allowed for a hidden number"); }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/whatsapp/sending", () => ({ WHATSAPP_SENDING_ENABLED: true }));
vi.mock("@/lib/whatsapp/pause", () => ({ isWhatsAppPaused: async () => false }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: admin }));

import { sendWhatsAppTextMessage } from "@/lib/services/whatsapp-gateway";
import { findEventPassForPhone } from "@/lib/services/whatsapp-event-pass";
import { findMemberByWhatsApp } from "@/lib/services/whatsapp-booking";

const HIDDEN = "IN.13491208655302741918";
const fetchMock = vi.fn(async (_url: string, _init: RequestInit) => ({ ok: true, json: async () => ({ messages: [{ id: "wamid.x" }] }) }));
beforeEach(() => {
  vi.stubEnv("WHATSAPP_ACCESS_TOKEN", "t");
  vi.stubEnv("WHATSAPP_PHONE_NUMBER_ID", "1");
  vi.stubGlobal("fetch", fetchMock);
  fetchMock.mockClear();
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });
const sentBody = () => JSON.parse(String(fetchMock.mock.calls[0][1].body));

it("replies to a WhatsApp user ID through the recipient field", async () => {
  await sendWhatsAppTextMessage({ recipientPhone: HIDDEN, text: "Hello" });
  expect(sentBody()).toMatchObject({ recipient: HIDDEN });
  expect(sentBody()).not.toHaveProperty("to");
});
it("still replies to phone numbers through the to field", async () => {
  await sendWhatsAppTextMessage({ recipientPhone: "+91 98765 43210", text: "Hello" });
  expect(sentBody()).toMatchObject({ to: "919876543210" });
});
it("never matches a hidden number with a member or a pass", async () => {
  expect(await findEventPassForPhone(HIDDEN)).toBeNull();
  expect(await findMemberByWhatsApp({} as never, HIDDEN)).toBeNull();
  expect(admin).not.toHaveBeenCalled();
});
