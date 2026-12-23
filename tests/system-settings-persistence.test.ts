import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/redis/client", () => ({ getRedisClient: () => null, withRedisTimeout: (p: unknown) => p }));

const upsert = vi.fn();
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: () => ({
      upsert,
      select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null, error: null }) }) }),
    }),
  }),
}));

import {
  getWebsiteMaintenanceConfig,
  recordMaintenanceAuditLog,
  setScheduledDowntimeConfig,
  setSubsystemMaintenanceConfig,
  setWebsiteMaintenanceConfig,
  setWhatsAppLockConfig,
} from "@/lib/services/system-settings";

const saves: Array<[string, () => Promise<unknown>]> = [
  ["website maintenance", () => setWebsiteMaintenanceConfig({ enabled: false, updatedBy: "Vikash" })],
  ["kill switches", () => setSubsystemMaintenanceConfig({ payments: { paused: false } }, { name: "Vikash" })],
  ["downtime planner", () => setScheduledDowntimeConfig({ scheduled: false, updatedBy: "Vikash" })],
  ["WhatsApp lock", () => setWhatsAppLockConfig({ locked: true, updatedBy: "Vikash" })],
  ["audit log", () => recordMaintenanceAuditLog({ action: "Test", adminName: "Vikash", details: "x" })],
];

describe("maintenance settings are really saved", () => {
  beforeEach(() => upsert.mockReset().mockResolvedValue({ error: null }));

  it.each(saves)("%s: never puts a name in the user id column and stays private", async (_name, save) => {
    await save();
    const row = upsert.mock.calls[0][0];
    expect(row.updated_by ?? null).toBeNull();
    expect(row.status).toBe("draft");
  });

  it.each(saves)("%s: reports a failure when the database refuses the save", async (_name, save) => {
    upsert.mockResolvedValue({ error: { code: "22P02", message: "invalid input" } });
    await expect(save()).rejects.toThrow("could not be saved");
  });

  it("does not switch maintenance on in memory when the save failed", async () => {
    upsert.mockResolvedValue({ error: { code: "22P02", message: "invalid input" } });
    await expect(setWebsiteMaintenanceConfig({ enabled: true })).rejects.toThrow();
    expect((await getWebsiteMaintenanceConfig()).enabled).toBe(false);
  });
});
