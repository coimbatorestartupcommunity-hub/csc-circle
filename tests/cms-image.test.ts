// @vitest-environment node
/** The pictures of updates disappeared once, because a question to the database was written in the wrong format. */
import { existsSync } from "node:fs";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ storage: { from: () => ({ download: async () => ({ data: new Blob(["picture"]), error: null }) }) } }) }));
import { GET } from "@/app/api/cms/image/route";

const PATH = "updates-media/2f10c9b7-9a36-4505-8751-e4d1ee20fda3.webp";
const asked: URL[] = [];
let covers: object[] = [];
let galleries: object[] = [];
beforeEach(() => {
  asked.length = 0;
  covers = [];
  galleries = [];
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://db.example.test");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "key");
  // The real client writes the question. Like the real database, this one refuses a gallery question that is not JSON.
  vi.stubGlobal("fetch", vi.fn(async (input: string | URL | Request) => {
    const url = new URL(input instanceof Request ? input.url : input);
    asked.push(url);
    const gallery = url.searchParams.get("gallery");
    if (gallery === null) return Response.json(covers);
    try {
      JSON.parse(gallery.replace(/^cs\./, ""));
    } catch {
      return Response.json({ message: "invalid input syntax for type json" }, { status: 400 });
    }
    return Response.json(galleries);
  }));
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });
const open = () => GET(new Request(`https://csc.example/api/cms/image?path=${encodeURIComponent(PATH)}`));

it("shows the cover of a published update", async () => {
  covers = [{ id: "1" }];
  const response = await open();
  expect(response.status).toBe(200);
  expect(response.headers.get("content-type")).toBe("image/webp");
});

it("finds a picture that is only in the gallery, and hides one that belongs to nothing published", async () => {
  galleries = [{ id: "1" }];
  expect((await open()).status).toBe(200);
  expect(asked[1].searchParams.get("gallery")).toBe(`cs.${JSON.stringify([{ path: PATH }])}`);
  galleries = [];
  expect((await open()).status).toBe(404);
});

it("has a JPG for the shared link of the event whose cover is a file of the website", () => {
  expect(existsSync("public/events/csc-joint-online-meeting-cover.webp")).toBe(true);
  expect(existsSync("public/events/csc-joint-online-meeting-cover.jpg")).toBe(true);
});
