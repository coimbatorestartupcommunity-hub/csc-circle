import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { revalidatePath, revalidateTag } from "next/cache";
import { NextResponse } from "next/server";
import { can, getAdminContext } from "@/lib/admin/gate";
import { invalidatePublicContent } from "@/lib/redis/cache";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { buildEventNoticeContent } from "@/lib/events/publish-surfaces";
import { sanitizeEventBanner } from "@/lib/media/images";
import type { SupabaseClient } from "@supabase/supabase-js";

const EVENT_COVER = /^event-covers\/[0-9a-f-]{36}\.webp$/i;
const PUBLIC_BASE = "https://csc.logicintelligencetechnologies.in";

/** Shows the notice of a published event on the website. Saving the event again refreshes the notice from the event itself. */
export async function POST(request: Request, { params }: { params: Promise<{ eventId: string }> }) {
  const ctx = await getAdminContext();
  if (ctx.mode !== "live" || !ctx.userId || !can(ctx, "events.publish")) {
    return NextResponse.json({ error: "You do not have the permission to publish events." }, { status: 403 });
  }
  if (request.headers.get("origin") !== new URL(request.url).origin) return NextResponse.json({ error: "Request origin could not be verified." }, { status: 403 });
  const { eventId } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(eventId)) return NextResponse.json({ error: "Event not found." }, { status: 404 });

  const admin = createAdminClient() as unknown as SupabaseClient;
  const { data: event, error: eventError } = await admin.from("events").select("id,slug,title,summary,description,starts_at,ends_at,venue,location,cover_image,status,admission").eq("id", eventId).maybeSingle();
  if (eventError || !event) return NextResponse.json({ error: "The event could not be loaded." }, { status: 404 });
  if (event.status !== "published") return NextResponse.json({ error: "Save the event as published first." }, { status: 409 });
  const storage = admin.storage.from("member-portraits");
  let bytes: Buffer | null = null;
  const coverPath = String(event.cover_image ?? "");
  if (EVENT_COVER.test(coverPath)) {
    const { data: cover, error: coverError } = await storage.download(coverPath);
    if (coverError || !cover) return NextResponse.json({ error: "The uploaded event cover could not be read." }, { status: 422 });
    bytes = Buffer.from(await cover.arrayBuffer());
  } else if (/^\/events\/[a-z0-9][a-z0-9-]*\.(?:jpg|jpeg|png|webp)$/i.test(coverPath)) {
    try {
      const mime = /\.png$/i.test(coverPath) ? "image/png" : /\.webp$/i.test(coverPath) ? "image/webp" : "image/jpeg";
      const normalized = await sanitizeEventBanner(await readFile(join(process.cwd(), "public", coverPath.slice(1))), mime);
      bytes = normalized.data;
    } catch { return NextResponse.json({ error: "The local event cover could not be prepared as a 4:3 banner." }, { status: 422 }); }
  }
  const { data: existingNotice, error: noticeLookupError } = await admin.from("event_notices").select("id,banner_path").eq("event_id", eventId).is("deleted_at", null).maybeSingle();
  if (noticeLookupError) return NextResponse.json({ error: "The event notice could not be checked." }, { status: 503 });
  const noticeBanner = /^event-banners\/[0-9a-f-]{36}\.webp$/i.test(String(existingNotice?.banner_path ?? "")) ? String(existingNotice?.banner_path) : bytes ? `event-banners/${randomUUID()}.webp` : null;
  const freshPaths = noticeBanner && existingNotice?.banner_path !== noticeBanner ? [noticeBanner] : [];
  const uploads = bytes ? await Promise.all(freshPaths.map((path) => storage.upload(path, bytes, { contentType: "image/webp", cacheControl: "3600", upsert: false }))) : [];
  if (uploads.some(({ error }) => error)) {
    await storage.remove(freshPaths);
    return NextResponse.json({ error: "The picture of the notice could not be prepared." }, { status: 503 });
  }

  const db = await createClient() as unknown as SupabaseClient;
  const noticeId = String(existingNotice?.id ?? randomUUID());
  const description = String(event.description ?? event.summary ?? "").trim();
  const noticeTitle = String(event.title ?? "").trim().slice(0, 100);
  const noticeContent = buildEventNoticeContent({ title: noticeTitle, summary: String(event.summary ?? ""), description });
  const { error: noticeError } = await db.rpc("csc_manage_event_notice", {
    operation: "publish", notice_id: noticeId, linked_event_id: eventId,
    notice_title: noticeTitle,
    notice_message: noticeContent.message,
    notice_button_label: noticeContent.buttonLabel, notice_banner_path: noticeBanner,
    starts_at: new Date().toISOString(), stops_at: String(event.ends_at), priority: 900,
  });
  if (noticeError) {
    await storage.remove(freshPaths);
    return NextResponse.json({ error: "The linked Event Notice could not be published." }, { status: 409 });
  }

  const eventUrl = `${PUBLIC_BASE}/events/${event.slug}`;
  revalidateTag("event-notices", { expire: 0 });
  revalidateTag("events", { expire: 0 });
  revalidatePath("/events");
  revalidatePath("/");
  await invalidatePublicContent("events", [String(event.slug)]);
  return NextResponse.json({ ok: true, eventUrl, noticeStatus: "published" });
}
