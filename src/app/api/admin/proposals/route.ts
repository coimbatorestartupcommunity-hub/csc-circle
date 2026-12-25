import { NextResponse } from "next/server";
import { isSafeOrigin } from "@/lib/auth/http";
import { z } from "zod";
import { revalidatePath, revalidateTag } from "next/cache";
import { getAdminContext, can } from "@/lib/admin/gate";
import { recordActivity, reservedAccess } from "@/lib/admin/reserved-access";
import { cleanProposalTitle, stripProposalContact } from "@/lib/proposals";
import { invalidatePublicContent } from "@/lib/redis/cache";
import { createAdminClient } from "@/lib/supabase/admin";
import { read } from "@/lib/supabase/read";

const proposalActionSchema = z.object({
  kind: z.enum(["collaboration", "event", "opportunity", "resource"]),
  id: z.string().min(1),
  action: z.enum(["approve", "reject", "delete"]),
});

export async function GET() {
  const ctx = await getAdminContext();
  if (ctx.mode === "closed") {
    return NextResponse.json({ error: "Admin system closed." }, { status: 403 });
  }
  if (ctx.mode === "forbidden" || !can(ctx, "content.manage")) {
    return NextResponse.json({ error: "Unauthorized access." }, { status: 403 });
  }

  try {
    const adminSb = createAdminClient() as any; // eslint-disable-line @typescript-eslint/no-explicit-any

    // 1. Collaboration Proposals (publication_status = 'draft')
    const collabData = await read(adminSb
      .from("collaborations")
      .select("id, slug, title, tagline, summary, story, category, status, publication_status, highlights, created_at")
      .eq("publication_status", "draft")
      .order("created_at", { ascending: false }));

    // 2. Event Proposals (title starts with [Proposal])
    const eventData = await read(adminSb
      .from("events")
      .select("id, slug, title, summary, description, category, format, venue, capacity, admission, status, starts_at, created_at")
      .ilike("title", "[Proposal]%")
      .order("created_at", { ascending: false }));

    // 3. Opportunity Intake (publication_status = 'draft' or source in ('community_submission','member_submission'))
    const oppData = await read(adminSb
      .from("opportunities")
      .select("id, slug, title, category, organization, location, participation_mode, contact, deadline, summary, description, source, publication_status, created_at")
      .or("publication_status.eq.draft,source.in.(community_submission,member_submission)")
      .order("created_at", { ascending: false }));

    // 4. Resource Submissions (publication_status = 'draft' or title ilike '[Proposal]%')
    const resData = await read(adminSb
      .from("resources")
      .select("id, slug, title, category, resource_type, summary, description, external_url, author, source_name, publication_status, created_at")
      .or("publication_status.eq.draft,title.ilike.%[Proposal]%")
      .order("created_at", { ascending: false }));

    return NextResponse.json({
      ok: true,
      collaborations: collabData,
      events: eventData,
      opportunities: oppData,
      resources: resData,
    });
  } catch (err) {
    console.error("Error fetching proposals:", err);
    return NextResponse.json({ error: "Failed to load proposals." }, { status: 500 });
  }
}

export async function POST(request: Request) {
  if (!isSafeOrigin(request)) return NextResponse.json({ error: "Request origin could not be verified." }, { status: 403 });
  const ctx = await getAdminContext();
  if (ctx.mode === "closed") {
    return NextResponse.json({ error: "Admin system closed." }, { status: 403 });
  }
  if (ctx.mode === "forbidden" || (!can(ctx, "content.manage") && !can(ctx, "events.publish"))) {
    return NextResponse.json({ error: "Unauthorized access." }, { status: 403 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
  }

  const parsed = proposalActionSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid proposal action request." }, { status: 422 });
  }

  const { kind, id, action } = parsed.data;
  const adminSb = createAdminClient() as any; // eslint-disable-line @typescript-eslint/no-explicit-any
  const now = new Date().toISOString();

  // Events need the events permission, everything else the content permission.
  if (!can(ctx, kind === "event" ? "events.publish" : "content.manage")) {
    return NextResponse.json({ error: "Unauthorized access." }, { status: 403 });
  }
  const table = ({ collaboration: "collaborations", event: "events", opportunity: "opportunities", resource: "resources" } as const)[kind];
  const statusColumn = kind === "event" ? "status" : "publication_status";

  const refresh = async () => {
    revalidateTag(table, { expire: 0 });
    revalidateTag("cms-public", { expire: 0 });
    revalidatePath(`/${table}`);
    revalidatePath("/");
    await invalidatePublicContent(table);
  };

  try {
    const { data: row, error: readError } = await adminSb.from(table).select("*").eq("id", id).maybeSingle();
    if (readError) throw new Error(readError.message);
    if (!row) return NextResponse.json({ error: "This proposal no longer exists." }, { status: 404 });

    if (action === "delete") {
      // Only drafts and archived proposals: a page that is live has to be taken offline first.
      if (row[statusColumn] === "published") return NextResponse.json({ error: "Unpublish this item before deleting it." }, { status: 409 });
      const { admin: owner, refusal } = await reservedAccess("records.delete");
      if (refusal) return refusal;
      const { error } = await adminSb.from(table).delete().eq("id", id);
      if (error) throw new Error(error.message);
      await recordActivity(owner, `admin.${kind}.permanently_deleted`, { type: kind, id }, { title: row.title ?? null });
      await refresh();
      return NextResponse.json({ ok: true, action, message: "Proposal removed." });
    }

    if (action === "reject") {
      const patch = kind === "collaboration" ? { status: "cancelled", publication_status: "archived" } : { [statusColumn]: "archived" };
      const { error } = await adminSb.from(table).update(patch).eq("id", id);
      if (error) throw new Error(error.message);
      await refresh();
      return NextResponse.json({ ok: true, action, message: "Proposal archived." });
    }

    // Approve. The proposer's contact details are kept in the audit log, which only administrators can read, and removed
    // from the text that becomes public.
    const title = cleanProposalTitle(row.title, "Community proposal");
    let patch: Record<string, unknown>;
    if (kind === "collaboration") {
      patch = { title, tagline: null, story: stripProposalContact(row.story), highlights: [], status: "ongoing", publication_status: "published", published_at: now };
    } else if (kind === "event") {
      // The date is only a placeholder and publishing emails members, so an approved event stays a draft for the editor.
      patch = { title, description: stripProposalContact(row.description), status: "draft" };
    } else if (kind === "opportunity") {
      patch = { publication_status: "published", publication_consent: true, organization_verified: true, published_at: now };
    } else {
      if (row.resource_type !== "link" && row.resource_type !== "video" && !row.document_path) {
        return NextResponse.json({ error: "Upload the PDF for this resource in the editor, then publish it there." }, { status: 409 });
      }
      patch = { title, description: stripProposalContact(row.description), publication_status: "published", published_at: now };
    }
    await adminSb.from("audit_logs").insert({
      action: "proposal.approved",
      actor_id: ctx.userId,
      target_type: kind,
      target_id: id,
      before: { title: row.title, text: row.story ?? row.description ?? null, highlights: row.highlights ?? null },
    });
    const { error } = await adminSb.from(table).update(patch).eq("id", id);
    if (error) throw new Error(error.message);
    await refresh();
    return NextResponse.json({
      ok: true,
      action,
      editUrl: kind === "event" ? `/admin/events/${id}/edit` : undefined,
      message: kind === "event" ? "Approved as a draft. Set the real date and publish it in the event editor." : "Approved and published.",
    });
  } catch (err) {
    console.error(`Error processing proposal ${action} for ${kind}:`, err);
    return NextResponse.json({ error: "The change could not be saved. Please try again." }, { status: 500 });
  }
}
