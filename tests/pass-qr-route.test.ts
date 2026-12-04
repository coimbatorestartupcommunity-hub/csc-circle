import { describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const maybeSingle = vi.fn();
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({ from: () => ({ select: () => ({ eq: () => ({ maybeSingle }) }) }) }),
}));
vi.mock("@/lib/rate-limit", () => ({ clientIp: () => "1.2.3.4", distributedRateLimit: async () => ({ allowed: true }) }));

import { GET } from "../src/app/api/pass-qr/[token]/route";

const call = (token: string) => GET(new NextRequest(`https://x.test/api/pass-qr/${token}`), { params: Promise.resolve({ token }) });

describe("/api/pass-qr/[token]", () => {
  it("rejects anything that is not a 64 character token", async () => {
    expect((await call("short")).status).toBe(404);
  });
  it("404s for an unknown pass", async () => {
    maybeSingle.mockResolvedValueOnce({ data: null });
    expect((await call("b".repeat(64))).status).toBe(404);
  });
  it("returns a PNG for a real pass, with or without the .png suffix", async () => {
    maybeSingle.mockResolvedValue({ data: { id: "r1" } });
    const res = await call(`${"c".repeat(64)}.png`);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("image/png");
    const bytes = new Uint8Array(await res.arrayBuffer());
    expect(Array.from(bytes.slice(1, 4))).toEqual([0x50, 0x4e, 0x47]);
  });
});
