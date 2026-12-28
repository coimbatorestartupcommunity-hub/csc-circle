import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { fetchDiscoverableMember } from "@/lib/services/member/discoverable";
import { loadGooglePicture } from "@/lib/media/google-picture";

const notFound = () => new NextResponse(null, { status: 404, headers: { "Cache-Control": "no-store" } });

/** One hour in the browser and half an hour in the network, so a photo that a member hides soon disappears everywhere. */
const CACHE = "public, max-age=3600, s-maxage=1800";

/** The photo of a member on the public CSC Profiles page. */
export async function GET(request: Request, { params }: { params: Promise<{ memberId: string }> }) {
  const { memberId } = await params;
  const member = await fetchDiscoverableMember(memberId).catch(() => null);
  if (!member?.has_photo) return notFound();

  const admin = createAdminClient();
  const { data: profile } = await admin.from("profiles").select("portrait_path,avatar_url").eq("id", memberId).maybeSingle();

  if (!profile?.portrait_path) {
    let address: unknown = profile?.avatar_url?.trim();
    if (!address) {
      const { data } = await admin.auth.admin.getUserById(memberId);
      const metadata = data?.user?.user_metadata;
      address = metadata?.avatar_url || metadata?.picture;
    }
    const picture = await loadGooglePicture(address);
    if (!picture) return notFound();
    return new NextResponse(picture.bytes, {
      headers: {
        "Content-Type": picture.type,
        "Cache-Control": CACHE,
        "X-Content-Type-Options": "nosniff",
        "Content-Disposition": "inline; filename=member-photo",
      },
    });
  }

  const etag = `W/"${Buffer.from(profile.portrait_path).toString("base64url")}"`;
  if (request.headers.get("if-none-match") === etag) {
    return new NextResponse(null, { status: 304, headers: { ETag: etag, "Cache-Control": CACHE } });
  }

  const { data, error } = await admin.storage.from("member-portraits").download(profile.portrait_path);
  if (error || !data) return notFound();
  return new NextResponse(data, {
    headers: {
      "Content-Type": "image/webp",
      "Cache-Control": CACHE,
      ETag: etag,
      "X-Content-Type-Options": "nosniff",
      "Content-Disposition": "inline; filename=member-profile.webp",
    },
  });
}
