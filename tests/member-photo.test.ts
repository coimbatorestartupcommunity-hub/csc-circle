import { afterEach, beforeEach, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  member: null as null | { has_photo: boolean },
  profile: { portrait_path: null as string | null, avatar_url: null as string | null },
  metadata: {} as Record<string, unknown>,
}));

vi.mock("@/lib/services/member/discoverable", () => ({ fetchDiscoverableMember: async () => state.member }));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: state.profile }) }) }) }),
    auth: { admin: { getUserById: async () => ({ data: { user: { user_metadata: state.metadata } } }) } },
    storage: { from: () => ({ download: async () => ({ data: new Blob(["webp"]), error: null }) }) },
  }),
}));

import { googlePictureUrl, loadGooglePicture } from "@/lib/media/google-picture";
import { GET } from "@/app/api/members/[memberId]/portrait/route";

const memberId = "11111111-1111-4111-8111-111111111111";
const photo = () => GET(new Request(`http://localhost/api/members/${memberId}/portrait`), { params: Promise.resolve({ memberId }) });
const upstream = vi.fn();

beforeEach(() => {
  state.member = { has_photo: true };
  state.profile = { portrait_path: null, avatar_url: null };
  state.metadata = {};
  upstream.mockReset().mockImplementation(async () => new Response("jpeg", { headers: { "content-type": "image/jpeg" } }));
  vi.stubGlobal("fetch", upstream);
});
afterEach(() => vi.unstubAllGlobals());

it.each([
  "https://evil.example/page.html",
  "https://googleusercontent.com.evil.example/a",
  "https://user:pass@lh3.googleusercontent.com/a",
  "https://lh3.googleusercontent.com:8443/a",
  "http://lh3.googleusercontent.com/a",
  "http://169.254.169.254/latest/meta-data",
  "javascript:alert(1)",
  "not a url",
  42,
  null,
])("never asks for %s", async (address) => {
  expect(googlePictureUrl(address)).toBeNull();
  expect(await loadGooglePicture(address)).toBeNull();
  expect(upstream).not.toHaveBeenCalled();
});

it("does not serve another website that a member stored as the photo", async () => {
  state.profile.avatar_url = "https://evil.example/page.html";
  const response = await photo();
  expect(response.status).toBe(404);
  expect(response.headers.get("location")).toBeNull();
  expect(upstream).not.toHaveBeenCalled();
});

it.each(["text/html", "image/svg+xml", "application/javascript", ""])("refuses an answer of type %s", async (type) => {
  state.profile.avatar_url = "https://lh3.googleusercontent.com/a/photo";
  upstream.mockImplementation(async () => new Response("<script>1</script>", { headers: { "content-type": type } }));
  expect((await photo()).status).toBe(404);
});

it("refuses a file that is too large, with and without a stated size", async () => {
  state.profile.avatar_url = "https://lh3.googleusercontent.com/a/photo";
  upstream.mockImplementation(async () => new Response("x", { headers: { "content-type": "image/jpeg", "content-length": "9000000" } }));
  expect((await photo()).status).toBe(404);
  upstream.mockImplementation(async () => new Response(new Uint8Array(3 * 1024 * 1024), { headers: { "content-type": "image/jpeg" } }));
  expect((await photo()).status).toBe(404);
});

it("serves the Google photo from the profile, or from the sign-in details", async () => {
  state.profile.avatar_url = "https://lh3.googleusercontent.com/a/photo";
  const response = await photo();
  expect(response.status).toBe(200);
  expect(response.headers.get("content-type")).toBe("image/jpeg");
  expect(response.headers.get("x-content-type-options")).toBe("nosniff");
  expect(await response.text()).toBe("jpeg");
  expect(upstream).toHaveBeenCalledWith("https://lh3.googleusercontent.com/a/photo", expect.objectContaining({ redirect: "error" }));

  state.profile.avatar_url = null;
  state.metadata = { picture: "https://lh3.googleusercontent.com/a/other" };
  expect((await photo()).status).toBe(200);
});

it("serves an uploaded portrait, and nothing for a member who is hidden or hides the photo", async () => {
  state.profile.portrait_path = `${memberId}/p.webp`;
  const response = await photo();
  expect(response.status).toBe(200);
  expect(response.headers.get("content-type")).toBe("image/webp");

  state.member = { has_photo: false };
  expect((await photo()).status).toBe(404);
  state.member = null;
  expect((await photo()).status).toBe(404);
});
