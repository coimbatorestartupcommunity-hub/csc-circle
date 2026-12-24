// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const ID = "11111111-1111-4111-8111-111111111111";
vi.mock("server-only", () => ({}));
vi.mock("@/lib/admin/gate", () => ({ getAdminContext: vi.fn(), can: (ctx: { permissions: Set<string> }, p: string) => ctx.permissions.has(p) }));
const service = vi.hoisted(() => ({ setContactMessageHandled: vi.fn(async () => true), deleteContactMessage: vi.fn(async () => true) }));
vi.mock("@/lib/services/contact-messages", () => service);
const audits: Record<string, unknown>[] = [];
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ from: () => ({ insert: async (row: Record<string, unknown>) => { audits.push(row); return { error: null }; } }) }) }));

import { getAdminContext } from "@/lib/admin/gate";
import { POST } from "@/app/api/admin/contact-messages/route";

const as = (permissions: string[]) => vi.mocked(getAdminContext).mockResolvedValue({ mode: "live", userId: "u1", roles: ["community_admin"], permissions: new Set(permissions) } as never);
const call = (body: unknown, origin = "https://csc.test") =>
  POST(new Request("https://csc.test/api/admin/contact-messages", { method: "POST", headers: { "Content-Type": "application/json", origin, host: "csc.test" }, body: JSON.stringify(body) }));

beforeEach(() => { vi.clearAllMocks(); audits.length = 0; as(["consultations.manage"]); });

describe("messages from the contact page", () => {
  it("marks a message as answered, opens it again and deletes it", async () => {
    as(["consultations.manage", "records.delete"]);
    for (const action of ["answered", "reopen", "delete"]) expect((await call({ id: ID, action })).status).toBe(200);
    expect(service.setContactMessageHandled.mock.calls).toEqual([[ID, true, "u1"], [ID, false, "u1"]]);
    expect(service.deleteContactMessage).toHaveBeenCalledWith(ID);
    expect(audits.map((row) => row.action)).toEqual(["contact_message.answered", "contact_message.reopen", "contact_message.delete"]);
  });

  it("changes nothing without permission, from another site or for an unknown message", async () => {
    expect((await call({ id: ID, action: "delete" }, "https://other.test")).status).toBe(403);
    as(["members.read"]);
    expect((await call({ id: ID, action: "delete" })).status).toBe(403);
    as(["consultations.manage"]);
    expect((await call({ id: "x", action: "delete" })).status).toBe(422);
    // Deleting for good is reserved, even for people who answer the messages.
    expect((await call({ id: ID, action: "delete" })).status).toBe(403);
    expect(service.deleteContactMessage).not.toHaveBeenCalled();
    as(["consultations.manage", "records.delete"]);
    service.deleteContactMessage.mockResolvedValueOnce(false);
    expect((await call({ id: ID, action: "delete" })).status).toBe(404);
  });

  it("says so when the change could not be saved", async () => {
    service.setContactMessageHandled.mockRejectedValueOnce(new Error("down"));
    const res = await call({ id: ID, action: "answered" });
    expect(res.status).toBe(503);
    expect(audits).toHaveLength(0);
  });
});
