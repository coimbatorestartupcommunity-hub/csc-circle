import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/**
 * Regression test: a site-wide `frame-src` that lists only the payment provider makes the browser block every other frame,
 * including the admin agreement PDF preview ("blocked"). Same-site and generated (blob:) frames must stay allowed,
 * while the page itself still cannot be framed by other sites.
 */
describe("site content security policy", () => {
  const config = readFileSync("next.config.ts", "utf8");
  const csp = /key: "Content-Security-Policy", value: "([^"]+)"/.exec(config)?.[1] ?? "";
  const directive = (name: string) => csp.split(";").map((d) => d.trim()).find((d) => d.startsWith(`${name} `)) ?? "";

  it("lets the site show its own PDFs and pages in frames", () => {
    expect(directive("frame-src")).toMatch(/'self'/);
    expect(directive("frame-src")).toMatch(/blob:/);
    expect(directive("object-src")).toMatch(/'self'/);
  });

  it("allows Cashfree checkout, drops the old provider, and blocks being framed elsewhere", () => {
    expect(directive("script-src")).toContain("https://sdk.cashfree.com");
    expect(directive("connect-src")).toContain("https://api.cashfree.com");
    expect(directive("frame-src")).toContain("https://*.cashfree.com");
    expect(csp.toLowerCase()).not.toContain("razorpay");
    expect(directive("frame-ancestors")).toBe("frame-ancestors 'self'");
    expect(config).toContain('{ key: "X-Frame-Options", value: "SAMEORIGIN" }');
  });
});
