import { ALREADY_SENT, hasOpenProposal } from "@/lib/services/already-sent";
import { NextResponse } from "next/server";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { rateLimit, rateLimitHeaders } from "@/lib/rate-limit";
import { dispatchTeamWhatsAppAlert } from "@/lib/services/team-alerts";

const resourceProposalSchema = z.object({
  title: z.string().min(3, "Enter a resource title.").max(180, "Title must be 180 characters or fewer."),
  category: z.string().min(2, "Select a category.").max(120, "Category must be 120 characters or fewer."),
  resourceType: z.string().default("guide"),
  summary: z.string().min(10, "Summary must be at least 10 characters.").max(600, "Summary must be 600 characters or fewer."),
  details: z.string().min(20, "Details must be at least 20 characters.").max(8000, "Details must be 8,000 characters or fewer."),
  externalUrl: z.string().url().nullable().optional().or(z.literal("")),
  contributorName: z.string().min(2, "Enter your name.").max(120, "Name must be 120 characters or fewer."),
  startup: z.string().max(180).optional(),
  email: z.string().email("Enter a valid email address."),
  phone: z.string().min(8, "Enter a valid phone number.").max(25),
  website_trap_field: z.string().max(0, "We could not accept this submission. Please reload the page and try again.").optional().or(z.literal("")),
});

export async function POST(request: Request) {
  const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "anonymous";
  const rl = rateLimit(`resource-proposal:${ip}`, 5, 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      { error: "Too many submissions. Please wait a moment before trying again." },
      {
        status: 429,
        headers: {
          ...rateLimitHeaders(rl, 5),
          "Cache-Control": "private, no-store",
        },
      }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
  }

  const parsed = resourceProposalSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Please verify all required resource proposal fields." },
      { status: 422 }
    );
  }

  const data = parsed.data;

  const now = new Date();
  const refCode = `RES-${Date.now().toString(36).toUpperCase()}-${Math.random().toString(36).substring(2, 6).toUpperCase()}`;

  const baseSlug = `proposal-${data.title.toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 45)}`;
  const slug = `${baseSlug}-${Date.now().toString(36)}`;

  try {
    const adminSb = createAdminClient() as any; // eslint-disable-line @typescript-eslint/no-explicit-any

    const description = `### Contributor & Context
- Contributor: ${data.contributorName}${data.startup ? `, ${data.startup}` : ""}
- Email: ${data.email} | Phone: ${data.phone}
- Reference Code: ${refCode}
${data.externalUrl ? `- External Link: ${data.externalUrl}` : ""}

### Resource Content & Playbook
${data.details}`;

    if (await hasOpenProposal("resources", `[Proposal] ${data.title}`, data.email)) return NextResponse.json({ error: ALREADY_SENT, already: true }, { status: 409, headers: { "Cache-Control": "private, no-store" } });

    const { data: saved, error } = await adminSb.from("resources").insert({
      slug,
      title: `[Proposal] ${data.title}`,
      category: data.category,
      // Without a PDF, a resource with a web address is a link; that is also the only kind that can be published as it is.
      resource_type: data.externalUrl ? "link" : ["guide", "document", "template"].includes(data.resourceType) ? data.resourceType : "guide",
      summary: data.summary,
      description,
      external_url: data.externalUrl || null,
      source_name: data.startup || null,
      source_organization: data.startup || null,
      source_url: data.externalUrl || null,
      author: data.contributorName,
      publication_status: "draft",
      publication_consent: true,
      created_at: now.toISOString(),
      updated_at: now.toISOString(),
    }).select("id").maybeSingle();

    if (error) {
      console.error("Failed to insert resource proposal:", error);
      throw error;
    }

    // Dispatch real-time alert to Leadership Team WhatsApp Group & Admin phone
    void dispatchTeamWhatsAppAlert({
      type: "resource_proposed",
      title: "New Community Resource Proposed",
      fields: {
        "Title": data.title,
        "Category": data.category,
        "Contributor": data.contributorName,
        "Startup / Org": data.startup || "Independent",
        "Email": data.email,
        "Phone": data.phone,
        "Reference": refCode,
      },
      actionUrl: "https://csc.logicintelligencetechnologies.in/admin/resources",
    }).catch((alertErr) => console.warn("[POST /api/resources/propose] Team alert note:", alertErr));

    return NextResponse.json({
      ok: true,
      id: saved?.id,
        referenceCode: refCode,
      message: "Resource submitted for editorial review.",
    });
  } catch (err) {
    console.error("Resource proposal submission error:", err);
    return NextResponse.json(
      { error: "Your resource could not be saved. Please try again, or email coimbatorestartupcommunity@gmail.com." },
      { status: 500 }
    );
  }
}
