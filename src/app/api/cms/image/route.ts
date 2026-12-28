import { createClient as createSupabaseClient } from "@supabase/supabase-js";
import { createAdminClient } from "@/lib/supabase/admin";
import { read } from "@/lib/supabase/read";

const PATH = /^(resource-media|opportunity-media|updates-media)\/[0-9a-f-]{36}\.webp$/i;
const indiaToday = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());

function anon() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) return null;
  return createSupabaseClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

export async function GET(request: Request) {
  try {
    const path = new URL(request.url).searchParams.get("path") ?? "";
    if (!PATH.test(path)) return new Response(null, { status: 404 });
    const db = anon();
    if (!db) return new Response(null, { status: 404 });

    // Anon reads are RLS-limited to published rows, so a hit proves the image
    // belongs to a published, publicly eligible record.
    let referenced = false;
    if (path.startsWith("resource-media/")) {
      const data = await read(db.from("resources").select("id").eq("cover_image_path", path).eq("publication_status", "published").limit(1));
      referenced = data.length > 0;
    } else if (path.startsWith("updates-media/")) {
      const covers = await read(db.from("community_updates").select("id").eq("cover_image_path", path).eq("publication_status", "published").limit(1));
      // The gallery is a JSON column: a list has to be written as JSON text, or the database refuses the question.
      const galleries = covers.length ? [] : await read(db.from("community_updates").select("id").contains("gallery", JSON.stringify([{ path }])).eq("publication_status", "published").limit(1));
      referenced = covers.length > 0 || galleries.length > 0;
    } else {
      const [banners, logos] = await Promise.all([
        read(db.from("opportunities").select("id").eq("banner_path", path).eq("publication_status", "published").or(`deadline.is.null,deadline.gte.${indiaToday()}`).limit(1)),
        read(db.from("opportunities").select("id").eq("org_logo_path", path).eq("publication_status", "published").or(`deadline.is.null,deadline.gte.${indiaToday()}`).limit(1)),
      ]);
      referenced = banners.length > 0 || logos.length > 0;
    }
    if (!referenced) return new Response(null, { status: 404, headers: { "Cache-Control": "public, max-age=60" } });

    const etag = `W/"${Buffer.from(path).toString("base64url")}"`;
    if (request.headers.get("if-none-match") === etag) {
      return new Response(null, {
        status: 304,
        headers: {
          "ETag": etag,
          "Cache-Control": "public, max-age=86400, s-maxage=604800, stale-while-revalidate=86400",
        },
      });
    }

    const admin = createAdminClient();
    const { data: image, error } = await admin.storage.from("member-portraits").download(path);
    if (error || !image) return new Response(null, { status: 404 });
    return new Response(await image.arrayBuffer(), {
      headers: {
        "Content-Type": "image/webp",
        "Content-Length": String(image.size),
        "Cache-Control": "public, max-age=86400, s-maxage=604800, stale-while-revalidate=86400",
        "ETag": etag,
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch {
    return new Response(null, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}
