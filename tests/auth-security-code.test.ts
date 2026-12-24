// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createAccountStore } from "./account-store-double";

const box = vi.hoisted(() => ({ store: null as unknown as ReturnType<typeof import("./account-store-double").createAccountStore> }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => box.store.admin }));
import { generateSecurityCode, verifySecurityCode } from "@/lib/auth/security-code";

beforeEach(() => { box.store = createAccountStore(); });

describe("security code for a password change", () => {
  it("works once, for the member it was created for", async () => {
    const code = await generateSecurityCode("member-1");
    expect(code).toMatch(/^\d{6}$/);
    expect(await verifySecurityCode("member-1", code === "111111" ? "222222" : "111111")).toBe(false);
    expect(await verifySecurityCode("member-2", code)).toBe(false);
    expect(await verifySecurityCode("member-1", code)).toBe(true);
    expect(await verifySecurityCode("member-1", code)).toBe(false);
  });

  it("is not created when it cannot be saved", async () => {
    box.store.state.failInsert = true;
    await expect(generateSecurityCode("member-1")).rejects.toThrow("could not be saved");
  });
});
