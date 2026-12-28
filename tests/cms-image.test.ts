// @vitest-environment node
import { existsSync } from "node:fs";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ storage: { from: () => ({ download: async () => ({ data: new Blob(["picture"]), error: null }) }) } }) }));
import { GET } from "@/app/api/cms/image/route";

let published: object[] = [];
beforeEach(() => {
  published = [];
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://db.example.test");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "key");
  vi.stubGlobal("fetch", vi.fn(async () => Response.json(published)));
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });
const open = (folder: string) => GET(new Request(`https://csc.example/api/cms/image?path=${folder}/2f10c9b7-9a36-4505-8751-e4d1ee20fda3.webp`));

it("shows a picture of a published opportunity, and hides one that belongs to nothing published", async () => {
  expect((await open("opportunity-media")).status).toBe(404);
  published = [{ id: "1" }];
  const response = await open("opportunity-media");
  expect(response.status).toBe(200);
  expect(response.headers.get("content-type")).toBe("image/webp");
});

it("never opens other private folders", async () => {
  published = [{ id: "1" }];
  for (const folder of ["portraits", "team-documents", "updates-media"]) expect((await open(folder)).status, folder).toBe(404);
});

it("has a JPG for the shared link of the event whose cover is a file of the website", () => {
  expect(existsSync("public/events/csc-joint-online-meeting-cover.webp")).toBe(true);
  expect(existsSync("public/events/csc-joint-online-meeting-cover.jpg")).toBe(true);
});
