import { ALREADY_SENT, hasOpenProposal } from "@/lib/services/already-sent";
import { NextResponse } from "next/server";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { rateLimit, rateLimitHeaders } from "@/lib/rate-limit";
import { dispatchTeamWhatsAppAlert } from "@/lib/services/team-alerts";

const eventProposalSchema = z.object({
  organizerName: z.string().min(2, "Enter organizer name.").max(120, "Organizer name must be 120 characters or fewer."),
  organization: z.string().max(180).optional(),
  email: z.string().email("Enter a valid email address."),
  phone: z.string().min(8, "Enter a valid phone number.").max(25),
  title: z.string().min(3, "Enter event title.").max(180, "Event title must be 180 characters or fewer."),
  category: z.string().min(2, "Select event category.").max(120),
  format: z.string().min(2, "Select event format.").max(120),
  proposedDate: z.string().nullable().optional(),
  capacity: z.string().max(20).optional(),
  venue: z.string().max(180).optional(),
  description: z.string().min(10, "Please describe the event in more detail.").max(4000),
  supportRequested: z.string().max(3000).optional(),
});

export async function POST(request: Request) {
  const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "anonymous";
  const rl = rateLimit(`event-proposal:${ip}`, 5, 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      { error: "Too many event proposals submitted. Please wait a moment." },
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

  const parsed = eventProposalSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Please verify all required event proposal fields." },
      { status: 422 }
    );
  }

  const data = parsed.data;
  const refCode = `EVT-${Date.now().toString(36).toUpperCase()}-${Math.random().toString(36).substring(2, 6).toUpperCase()}`;

  const baseSlug = `proposal-${data.title.toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 40)}`;
  const slug = `${baseSlug}-${Date.now().toString(36)}`;

  // The table needs a date. This is only a placeholder: the organiser sets the real one in the event editor.
  const startsAt = new Date(Date.now() + 14 * 24 * 60 * 60 * 1000).toISOString();
  const endsAt = new Date(Date.now() + 14 * 24 * 60 * 60 * 1000 + 2 * 60 * 60 * 1000).toISOString();
  const capacityNum = parseInt(data.capacity || "50", 10) || 50;

  const fullDescription = `[COMMUNITY EVENT PROPOSAL - ${refCode}]\n\nOrganizer: ${data.organizerName}\nOrganization: ${data.organization || "Independent"}\nEmail: ${data.email}\nPhone/WhatsApp: ${data.phone}\nProposed Timing: ${data.proposedDate || "Flexible"}\nTarget Capacity: ${capacityNum}\nVenue Request: ${data.venue || "TBD"}\n\nOutline & Agenda:\n${data.description}\n\nSupport Requested from CSC:\n${data.supportRequested || "Promotion and ticketing."}`;

  try {
    const adminSb = createAdminClient() as any; // eslint-disable-line @typescript-eslint/no-explicit-any

    if (await hasOpenProposal("events", `[Proposal] ${data.title}`, data.email)) return NextResponse.json({ error: ALREADY_SENT, already: true }, { status: 409, headers: { "Cache-Control": "private, no-store" } });

    const { data: saved, error } = await adminSb.from("events").insert({
      slug,
      title: `[Proposal] ${data.title}`,
      summary: data.description.slice(0, 200),
      description: fullDescription,
      category: data.category.toLowerCase().includes("workshop") ? "workshop" : "meetup",
      format: data.format.toLowerCase().includes("virtual") || data.format.toLowerCase().includes("online") ? "online" : data.format.toLowerCase().includes("hybrid") ? "hybrid" : "offline",
      venue: data.venue || null,
      location: "Coimbatore",
      capacity: capacityNum,
      admission: "free",
      status: "draft",
      starts_at: startsAt,
      ends_at: endsAt,
    }).select("id").maybeSingle();

    if (error) throw new Error(error.message);

    // Dispatch real-time alert to Leadership Team WhatsApp Group & Admin phone
    void dispatchTeamWhatsAppAlert({
      type: "event_proposed",
      title: "New Community Event Proposed",
      fields: {
        "Title": data.title,
        "Organizer": data.organizerName,
        "Organization": data.organization || "Independent",
        "Email": data.email,
        "Phone": data.phone,
        "Format": data.format,
        "Proposed Date": data.proposedDate || "Flexible",
        "Reference": refCode,
      },
      actionUrl: "https://csc.logicintelligencetechnologies.in/admin/events",
    }).catch((alertErr) => console.warn("[POST /api/events/propose] Team alert note:", alertErr));

    return NextResponse.json(
      {
        ok: true,
        id: saved?.id,
        referenceCode: refCode,
        message: "Event proposal submitted successfully and queued in admin dashboard.",
      },
      {
        headers: {
          ...rateLimitHeaders(rl, 5),
          "Cache-Control": "private, no-store",
        },
      }
    );
  } catch (cause) {
    console.error("Event proposal error:", cause);
    return NextResponse.json(
      { error: "Your event proposal could not be saved. Please try again, or email coimbatorestartupcommunity@gmail.com." },
      { status: 503, headers: { ...rateLimitHeaders(rl, 5), "Cache-Control": "private, no-store" } },
    );
  }
}
