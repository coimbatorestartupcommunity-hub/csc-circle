import { getMemberContext } from "@/lib/services/member/context";
import { loadGooglePicture } from "@/lib/media/google-picture";

const notFound = () => new Response("Not found", { status: 404, headers: { "Cache-Control": "private, no-store" } });

/** The signed-in member's Google profile picture, served from our own address. */
export async function GET() {
  const context = await getMemberContext();
  if (context.mode !== "live" || !context.user) return notFound();

  const metadata = context.user.user_metadata;
  const picture = await loadGooglePicture(metadata?.avatar_url ?? metadata?.picture);
  if (!picture) return notFound();
  return new Response(picture.bytes, {
    headers: {
      "Content-Type": picture.type,
      "Content-Length": String(picture.bytes.byteLength),
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
