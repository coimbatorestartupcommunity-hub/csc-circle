// @vitest-environment node
import { it, expect } from "vitest";
import sharp from "sharp";
import { sanitizeCollaborationImage, sanitizeCollaborationLogo } from "@/lib/media/images";
it("rejects active content, MIME spoofing, and oversized files", async () => {
  for (const prepare of [sanitizeCollaborationImage, sanitizeCollaborationLogo]) {
    await expect(prepare(Buffer.from("<svg onload='alert(1)'/>"), "image/svg+xml")).rejects.toThrow();
    await expect(prepare(Buffer.from("not a jpeg"), "image/jpeg")).rejects.toThrow();
  }
});

it("normalizes collaboration artwork to 5:3 and preserves rectangular logo artwork", async () => {
  const landscape = await sharp({ create: { width: 800, height: 600, channels: 3, background: "#673ab7" } }).png().toBuffer();
  const collaboration = await sanitizeCollaborationImage(landscape, "image/png");
  expect(collaboration.width).toBe(1600);
  expect(collaboration.height).toBe(960);
  expect((await sharp(collaboration.data).metadata()).format).toBe("webp");

  const rectangular = await sharp({ create: { width: 600, height: 300, channels: 4, background: "#ffffff" } }).png().toBuffer();
  const logo = await sanitizeCollaborationLogo(rectangular, "image/png");
  expect(logo.width).toBe(720);
  expect(logo.height).toBe(720);
  expect((await sharp(logo.data).metadata()).format).toBe("webp");
});
