// @vitest-environment node
import { describe, expect, it } from "vitest";
import { clientIp, extractValidIp } from "@/lib/rate-limit";

describe("the internet address of a visitor", () => {
  it("extracts valid IP when injected with garbage prefix in X-Forwarded-For", () => {
    const req = new Request("https://csc.example/api/test", {
      headers: {
        "x-forwarded-for": "malicious_prefix, 203.0.113.195",
      },
    });
    expect(clientIp(req)).toBe("203.0.113.195");
  });

  it("extracts valid IP when multiple garbage and injection payloads precede it", () => {
    const payloads = [
      "attack_prefix_1, attack_prefix_2, 203.0.113.195",
      "'; DROP TABLE users; --, 203.0.113.195",
      "<script>alert('xss')</script>, 203.0.113.195",
      "\" OR 1=1 --, 203.0.113.195:8080",
      "  garbage_with_whitespace  , 203.0.113.195",
    ];

    for (const payload of payloads) {
      const req = new Request("https://csc.example/api/test", {
        headers: { "x-forwarded-for": payload },
      });
      expect(clientIp(req)).toBe("203.0.113.195");
    }
  });

  it("ignores invalid IP strings and picks the first valid candidate", () => {
    const req = new Request("https://csc.example/api/test", {
      headers: {
        "x-forwarded-for": "999.999.999.999, 10.0.0.1",
      },
    });
    expect(clientIp(req)).toBe("10.0.0.1");
  });

  it("rejects out-of-range octets and invalid formats, picking leftmost valid IP", () => {
    const tests = [
      { header: "256.0.0.1, 10.0.0.1", expected: "10.0.0.1" },
      { header: "1.2.3.4.5, 172.16.0.1", expected: "172.16.0.1" },
      { header: "0x7f.0.0.1, 192.168.1.1", expected: "192.168.1.1" },
      { header: "-1.0.0.1, 10.10.10.10", expected: "10.10.10.10" },
      { header: "not-an-ip.com, 10.0.0.1", expected: "10.0.0.1" },
    ];

    for (const { header, expected } of tests) {
      const req = new Request("https://csc.example/api/test", {
        headers: { "x-forwarded-for": header },
      });
      expect(clientIp(req)).toBe(expected);
    }
  });

  it("extracts valid bracketed IPv6 with ports", () => {
    const req = new Request("https://csc.example/api/test", {
      headers: {
        "x-forwarded-for": "[2001:db8::1]:8080",
      },
    });
    expect(clientIp(req)).toBe("2001:db8::1");
  });

  it("handles various IPv6 bracketed, unbracketed, and port combinations", () => {
    expect(extractValidIp("[2001:db8::1]:8080")).toBe("2001:db8::1");
    expect(extractValidIp("[2001:db8::1]")).toBe("2001:db8::1");
    expect(extractValidIp("2001:db8::1")).toBe("2001:db8::1");
    expect(extractValidIp("[::1]:3000")).toBe("::1");
    expect(extractValidIp("[fe80::1]:443")).toBe("fe80::1");
    expect(
      extractValidIp("[2001:0db8:85a3:0000:0000:8a2e:0370:7334]:8443")
    ).toBe("2001:0db8:85a3:0000:0000:8a2e:0370:7334");

    // Malformed bracketed IPv6 should be rejected
    expect(extractValidIp("[2001:db8:::1]:8080")).toBeNull();
    expect(extractValidIp("[invalid_hex]:8080")).toBeNull();
  });

  it("extracts valid IPv4 with ports", () => {
    const req = new Request("https://csc.example/api/test", {
      headers: {
        "x-forwarded-for": "198.51.100.42:3000",
      },
    });
    expect(clientIp(req)).toBe("198.51.100.42");
  });

  it("handles various IPv4 port formats", () => {
    expect(extractValidIp("198.51.100.42:3000")).toBe("198.51.100.42");
    expect(extractValidIp("203.0.113.195:8080")).toBe("203.0.113.195");
    expect(extractValidIp("127.0.0.1:80")).toBe("127.0.0.1");
    expect(extractValidIp("10.0.0.1:65535")).toBe("10.0.0.1");

    // Valid plain IP
    expect(extractValidIp("198.51.100.42")).toBe("198.51.100.42");
  });

  it("falls back safely to 'unknown' on empty headers, whitespace headers, or missing headers", () => {
    // Empty headers object
    const reqMissing = new Request("https://csc.example/api/test");
    expect(clientIp(reqMissing)).toBe("unknown");

    // Empty string
    const reqEmpty = new Request("https://csc.example/api/test", {
      headers: { "x-forwarded-for": "" },
    });
    expect(clientIp(reqEmpty)).toBe("unknown");

    // Pure whitespace
    const reqWhitespace = new Request("https://csc.example/api/test", {
      headers: { "x-forwarded-for": "    " },
    });
    expect(clientIp(reqWhitespace)).toBe("unknown");

    // Only commas and spaces
    const reqCommas = new Request("https://csc.example/api/test", {
      headers: { "x-forwarded-for": ", ,   , " },
    });
    expect(clientIp(reqCommas)).toBe("unknown");

    // Only invalid garbage across all headers
    const reqAllGarbage = new Request("https://csc.example/api/test", {
      headers: {
        "x-forwarded-for": "malformed_1, malformed_2",
        "x-real-ip": "not_an_ip",
        "x-vercel-forwarded-for": "999.999.999.999",
        "cf-connecting-ip": "attacker.proxy",
      },
    });
    expect(clientIp(reqAllGarbage)).toBe("unknown");
  });

  it("enforces trusted proxy header precedence chain", () => {
    // 1. X-Forwarded-For takes precedence over X-Real-IP
    const req1 = new Request("https://csc.example/api/test", {
      headers: {
        "x-forwarded-for": "203.0.113.10",
        "x-real-ip": "203.0.113.20",
      },
    });
    expect(clientIp(req1)).toBe("203.0.113.10");

    // 2. Fallback to X-Real-IP when X-Forwarded-For is all garbage
    const req2 = new Request("https://csc.example/api/test", {
      headers: {
        "x-forwarded-for": "junk_1, junk_2",
        "x-real-ip": "203.0.113.20:8080",
      },
    });
    expect(clientIp(req2)).toBe("203.0.113.20");

    // 3. Fallback to X-Vercel-Forwarded-For when X-Forwarded-For and X-Real-IP are missing/invalid
    const req3 = new Request("https://csc.example/api/test", {
      headers: {
        "x-real-ip": "invalid",
        "x-vercel-forwarded-for": "junk, 203.0.113.30",
      },
    });
    expect(clientIp(req3)).toBe("203.0.113.30");

    // 4. Fallback to CF-Connecting-IP
    const req4 = new Request("https://csc.example/api/test", {
      headers: {
        "cf-connecting-ip": "[2001:db8::99]:443",
      },
    });
    expect(clientIp(req4)).toBe("2001:db8::99");
  });
});
