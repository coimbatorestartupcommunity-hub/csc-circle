import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  __clearRedisErrorsForTests,
  __resetRedisClientForTests,
} from "@/lib/redis/client";

beforeEach(() => {
  vi.stubEnv("CSC_REDIS_ENABLED", "true");
  vi.stubEnv("CSC_REDIS_CACHE", "true");
  vi.stubEnv("CSC_REDIS_RATE_LIMIT", "true");
  vi.stubEnv("CSC_REDIS_ENV", "test");
  __clearRedisErrorsForTests();
});

afterEach(() => {
  __resetRedisClientForTests();
  __clearRedisErrorsForTests();
  vi.unstubAllEnvs();
});

describe("command timeout", () => {
  it("bounds slow commands", async () => {
    const { withRedisTimeout } = await import("@/lib/redis/client");
    await expect(withRedisTimeout(new Promise(() => {}), 20)).rejects.toThrow(/timed out/);
  });
});
