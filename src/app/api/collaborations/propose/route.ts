import { ALREADY_SENT, hasOpenProposal } from "@/lib/services/already-sent";
import { NextResponse } from "next/server";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { rateLimit, rateLimitHeaders } from "@/lib/rate-limit";
import { addPartnerFromProposal } from "@/lib/partners/store";
import { dispatchTeamWhatsAppAlert } from "@/lib/services/team-alerts";

const proposalSchema = z.object({
  organizationName: z.string().min(2, "Enter organization name.").max(180, "Organization name must be 180 characters or fewer."),
  representativeName: z.string().min(2, "Enter representative name.").max(120, "Representative name must be 120 characters or fewer."),
  designation: z.string().max(120).optional(),
  email: z.string().email("Enter a valid email address."),
  phone: z.string().min(8, "Enter a valid phone number.").max(25),
  website: z.string().url().nullable().optional(),
  category: z.string().min(2, "Select a category.").max(120),
  district: z.string().max(60).optional(),
  reason: z.string().min(10, "Please provide more details on the reason.").max(3000),
  benefits: z.string().min(10, "Please provide more details on the benefits.").max(3000),
  supportRequested: z.string().max(3000).optional(),
});

export async function POST(request: Request) {
  const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "anonymous";
  const rl = rateLimit(`collab-proposal:${ip}`, 5, 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      { error: "Too many proposal submissions. Please wait a moment." },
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

  const parsed = proposalSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Please verify all required proposal fields." },
      { status: 422 }
    );
  }

  const data = parsed.data;
  const now = new Date();
  const refCode = `COL-${Date.now().toString(36).toUpperCase()}-${Math.random().toString(36).substring(2, 6).toUpperCase()}`;

  const baseSlug = `proposal-${data.organizationName.toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 40)}`;
  const slug = `${baseSlug}-${Date.now().toString(36)}`;

  try {
    const adminSb = createAdminClient() as any; // eslint-disable-line @typescript-eslint/no-explicit-any

    if (await hasOpenProposal("collaborations", `${data.organizationName}: ${data.category}`, data.email)) return NextResponse.json({ error: ALREADY_SENT, already: true }, { status: 409, headers: { "Cache-Control": "private, no-store" } });

    const { data: saved, error } = await adminSb.from("collaborations").insert({
      slug,
      title: `${data.organizationName}: ${data.category}`,
      tagline: `Partnership proposal submitted by ${data.representativeName} (${data.designation || "Representative"})`,
      summary: data.reason.slice(0, 280),
      story: `### Collaboration Rationale\n${data.reason}\n\n### Benefits Offered to CSC Founders\n${data.benefits}\n\n### Support Requested\n${data.supportRequested || "None specified."}\n\n### Contact Information\n• Representative: ${data.representativeName} (${data.designation || "N/A"})\n• Email: ${data.email}\n• Phone: ${data.phone}\n• District: ${data.district || "N/A"}\n• Website: ${data.website || "N/A"}\n• Reference Code: ${refCode}`,
      category: data.category,
      // The table allows only upcoming, ongoing, completed and cancelled. The reference code marks it as a proposal.
      status: "upcoming",
      publication_status: "draft",
      highlights: {
        referenceCode: refCode,
        organizationName: data.organizationName,
        representativeName: data.representativeName,
        designation: data.designation,
        email: data.email,
        phone: data.phone,
        website: data.website,
        district: data.district,
        benefits: data.benefits,
        supportRequested: data.supportRequested,
        submittedAt: now.toISOString(),
      },
    }).select("id").maybeSingle();

    if (error) throw new Error(error.message);
    // The team follows up in Partner Contacts.
    await addPartnerFromProposal(data);

      void dispatchTeamWhatsAppAlert({
        type: "collaboration_proposed",
        title: "New Partnership & Collaboration Proposal",
        fields: {
          "Organization": data.organizationName,
          "Representative": `${data.representativeName} (${data.designation || "Representative"})`,
          "Category": data.category,
          "District": data.district,
          "Email": data.email,
          "Phone": data.phone,
          "Website": data.website || "N/A",
          "Reference Code": refCode,
          "Benefits": data.benefits.slice(0, 150) + (data.benefits.length > 150 ? "..." : ""),
        },
        actionUrl: "https://csc.logicintelligencetechnologies.in/admin/collaborations",
      }).catch((err) => console.warn("[team-alert] collaboration proposal error:", err));

    return NextResponse.json(
      {
        ok: true,
        id: saved?.id,
        referenceCode: refCode,
        message: "Collaboration proposal queued successfully for administrative review.",
      },
      {
        headers: {
          ...rateLimitHeaders(rl, 5),
          "Cache-Control": "private, no-store",
        },
      }
    );
  } catch (cause) {
    console.error("Collaboration proposal failure:", cause);
    return NextResponse.json(
      { error: "Your proposal could not be saved. Please try again, or email coimbatorestartupcommunity@gmail.com." },
      { status: 503, headers: { ...rateLimitHeaders(rl, 5), "Cache-Control": "private, no-store" } },
    );
  }
}
