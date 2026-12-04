import { describe, expect, it } from "vitest";
import { hasCronSecret } from "../src/lib/internal/cron-auth";

const SECRET = "a-long-enough-cron-secret-0123456789";
const req = (headers: Record<string, string>) => new Request("http://localhost/x", { headers });

describe("hasCronSecret", () => {
  it("accepts the exact bearer token", () => {
    expect(hasCronSecret(req({ authorization: `Bearer ${SECRET}` }), [{ value: SECRET, minLength: 16 }])).toBe(true);
  });

  it("accepts the secret in a listed custom header only", () => {
    expect(hasCronSecret(req({ "x-cron-secret": SECRET }), [{ value: SECRET, minLength: 16 }], ["x-cron-secret"])).toBe(true);
    expect(hasCronSecret(req({ "x-cron-secret": SECRET }), [{ value: SECRET, minLength: 16 }])).toBe(false);
  });

  it("never trusts client-settable markers such as x-vercel-cron", () => {
    expect(hasCronSecret(req({ "x-vercel-cron": "1" }), [{ value: SECRET, minLength: 16 }])).toBe(false);
  });

  it("rejects wrong, near-miss, empty and different-length tokens", () => {
    const secrets = [{ value: SECRET, minLength: 16 }];
    expect(hasCronSecret(req({ authorization: `Bearer ${SECRET}x` }), secrets)).toBe(false);
    expect(hasCronSecret(req({ authorization: `Bearer ${SECRET.slice(0, -1)}` }), secrets)).toBe(false);
    expect(hasCronSecret(req({ authorization: "Bearer " }), secrets)).toBe(false);
    expect(hasCronSecret(req({}), secrets)).toBe(false);
  });

  it("treats unset or too-short secrets as unconfigured, even if the caller sends the same value", () => {
    expect(hasCronSecret(req({ authorization: "Bearer short" }), [{ value: "short", minLength: 16 }])).toBe(false);
    expect(hasCronSecret(req({ authorization: "Bearer undefined" }), [{ value: undefined, minLength: 16 }])).toBe(false);
    expect(hasCronSecret(req({ authorization: "Bearer " }), [{ value: "", minLength: 0 }])).toBe(false);
  });
});
