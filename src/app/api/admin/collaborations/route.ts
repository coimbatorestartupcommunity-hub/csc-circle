import { after, NextResponse } from "next/server";
import { revalidatePath, revalidateTag } from "next/cache";
import { can, getAdminContext } from "@/lib/admin/gate";
import { createClient } from "@/lib/supabase/server";
import { collaborationSaveSchema } from "@/lib/validations/collaboration";
import { stripProposalContact } from "@/lib/proposals";
import { invalidatePublicContent } from "@/lib/redis/cache";
import { notifyAttendeesOfCollaboration } from "@/lib/notifications/collaboration-published";

export async function POST(request: Request) {
  if (request.headers.get("origin") !== new URL(request.url).origin) {
    return NextResponse.json({ error: "Request origin could not be verified." }, { status: 403 });
  }

  const context = await getAdminContext();
  if (context.mode !== "live" || !can(context, "content.manage")) {
    return NextResponse.json({ error: "You are not authorized to manage collaborations." }, { status: 403 });
  }

  const parsed = collaborationSaveSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "Check the collaboration details and try again." }, { status: 422 });
  }

  const value = parsed.data;
  const supabase = await createClient();
  const { data: previous } = value.id
    ? await supabase.from("collaborations").select("publication_status").eq("id", value.id).maybeSingle()
    : { data: null };
  const { data: id, error } = await supabase.rpc("csc_save_collaboration", {
    payload: {
      id: value.id ?? null,
      slug: value.slug,
      title: value.title,
      tagline: value.tagline,
      summary: value.summary,
      story: value.publicationStatus === "published" ? stripProposalContact(value.story) : value.story,
      category: value.category,
      status: value.status,
      publication_status: value.publicationStatus,
      featured_image_path: value.featuredImagePath,
      partner_ids: value.partnerIds,
      event_id: value.eventId,
      // The editor uses Asia/Kolkata wall time; store it as an explicit +05:30 instant.
      event_date: value.eventDate ? new Date(`${value.eventDate}:00+05:30`).toISOString() : "",
      venue_name: value.venueName,
      venue_address: value.venueAddress,
      seo_title: value.seoTitle,
      meta_description: value.metaDescription,
      highlights: value.highlights,
      media: value.media,
    },
  });

  if (error || !id) {
    const forbidden = error?.code === "42501";
    return NextResponse.json(
      { error: forbidden ? "You are not authorized to manage collaborations." : "The collaboration could not be saved. Check for a duplicate slug or invalid partner/event selection." },
      { status: forbidden ? 403 : 422 },
    );
  }

  // Attendees are told only when the page goes online, not on later edits.
  if (value.publicationStatus === "published" && previous?.publication_status !== "published" && value.eventId) {
    const eventId = value.eventId;
    after(() =>
      notifyAttendeesOfCollaboration({ id: String(id), slug: value.slug, title: value.title, eventId }).catch((err) =>
        console.error("[collaborations] attendees could not be told:", err instanceof Error ? err.message : "unknown error"),
      ),
    );
  }

  revalidateTag("collaborations", "max");
  revalidatePath("/collaborations");
  revalidatePath(`/collaborations/${value.slug}`);
  await invalidatePublicContent("collaborations", [value.slug]);
  revalidatePath("/admin/collaborations");
  return NextResponse.json({ id, slug: value.slug });
}
