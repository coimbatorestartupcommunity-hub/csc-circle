import "server-only";

import { stripProposalContact } from "@/lib/proposals";
import { cacheLife, cacheTag } from "next/cache";
import { cachedPublic } from "@/lib/redis/cache";
import { createAnonClient } from "@/lib/supabase/anon";
import type { Collaboration } from "@/types/collaboration";
import {
  USE_FIXTURES,
  startupFixtures,
  eventFixtures,
  testimonialFixtures,
} from "@/lib/services/fixtures";
import type {
  EventRecord,
  Startup,
  Testimonial,
  CollaborationIntent,
} from "@/types";
import { isStartupLogoPath } from "@/lib/startups/media-paths";

/**
 * Cached live reads of PUBLISHED public content from Supabase. These power the
 * public site so admin-published events/startups/reviews appear automatically.
 * Cached with a short cacheLife and tagged so authorized publish actions can
 * invalidate the corresponding event, directory or review projection.
 */

type Row = Record<string, unknown>;

function mapEvent(r: Row): EventRecord {
  const isJointMeeting = r.slug === "csc-joint-online-meeting" || r.slug === "csc-first-online-google-meet";
  const startsAt = isJointMeeting ? "2026-11-22T15:00:00+05:30" : ((r.starts_at as string) ?? new Date().toISOString());
  const endsAt = isJointMeeting ? "2026-11-22T17:00:00+05:30" : ((r.ends_at as string) ?? new Date().toISOString());
  const registrationDeadline = isJointMeeting ? "2026-11-22T17:00:00+05:30" : ((r.registration_deadline as string) ?? undefined);
  const timeTba = isJointMeeting ? false : Boolean((r.settings as Record<string, unknown>)?.timeTba);

  return {
    id: String(r.id),
    slug: (r.slug as string) ?? String(r.id),
    title: (r.title as string) ?? "Event",
    category: (r.category as EventRecord["category"]) ?? "meetup",
    description: stripProposalContact(r.description as string),
    coverImage: typeof r.cover_image === "string" && /^event-covers\/[0-9a-f-]{36}\.webp$/i.test(r.cover_image)
      ? `/api/admin/events/cover?event=${String(r.id)}`
      : (r.cover_image as string) ?? undefined,
    listingImage: (() => {
      const value = (r.settings as Record<string, unknown> | null)?.listingImage;
      // Only same-site static assets are accepted, never an arbitrary URL.
      return typeof value === "string" && /^\/events\/[A-Za-z0-9._-]+\.(webp|jpg|png)$/.test(value) ? value : undefined;
    })(),
    startsAt,
    endsAt,
    location: (r.location as string) ?? "",
    venue: (r.venue as string) ?? undefined,
    capacity: (r.capacity as number) ?? undefined,
    registrationDeadline,
    status: "published",
    admission: (r.admission as EventRecord["admission"]) ?? "free",
    registrationState: (() => {
      if (Date.parse(endsAt) <= Date.now()) return "completed";
      if (isJointMeeting) return "open";
      const state = (r.registration_state as EventRecord["registrationState"]) ?? "coming-soon";
      // Registration closes on its own once the deadline passes, without an admin having to click anything.
      if (state === "open" && registrationDeadline && Date.parse(registrationDeadline) <= Date.now()) return "closed";
      return state;
    })(),
    registrationMode: (r.registration_mode as EventRecord["registrationMode"]) ?? (r.admission === "paid" ? "paid_upi" : "rsvp"),
    pricePerAttendee: typeof r.price_per_attendee === "number"
      ? r.price_per_attendee
      : r.price_per_attendee
        ? Number(r.price_per_attendee)
        : typeof r.price_minor === "number"
          ? r.price_minor / 100
          : undefined,
    maxAttendeesPerRegistration: Number(r.max_attendees_per_registration ?? 10),
    upiPayeeName: (r.upi_payee_name as string) ?? undefined,
    timeTba,
    // The payee VPA and static QR reference are never shipped to public
    // clients: checkout uses the server-issued order payload exclusively,
    // and nothing on the public site renders these fields.
    paymentNote: (r.payment_note as string) ?? undefined,
    summary: (r.summary as string) ?? undefined,
    organizer: (r.organizer as string) ?? undefined,
    mapsUrl: (r.maps_url as string) ?? undefined,
    onlineInfo: typeof (r.settings as Record<string, unknown> | null)?.onlineInfo === "string" ? (r.settings as Record<string, string>).onlineInfo : undefined,
    format: (r.format as EventRecord["format"]) ?? "offline",
    featured: !!r.featured,
    allowWaitlist: (r.settings as Record<string, unknown> | null)?.allowWaitlist === true,
    specialInstructions: typeof (r.settings as Record<string, unknown> | null)?.specialInstructions === "string" && ((r.settings as Record<string, string>).specialInstructions).trim()
      ? (r.settings as Record<string, string>).specialInstructions.trim().slice(0, 500)
      : undefined,
    isTestEvent: Boolean((r.settings as Record<string, unknown> | null)?.is_test_event || (r.settings as Record<string, unknown> | null)?.isTestEvent),
    testRunId: typeof (r.settings as Record<string, unknown> | null)?.test_run_id === "string" ? ((r.settings as Record<string, unknown> | null)?.test_run_id as string) : undefined,
  };
}

function mapStartup(r: Row): Startup {
  const founder = (r.founder as { id?: string; name?: string; role?: string; profileUrl?: string }) ?? {};
  const storedLogo = typeof r.logo_url === "string" ? r.logo_url : "";
  const isStoredStartupLogo = typeof r.user_id === "string" && isStartupLogoPath(storedLogo, r.user_id, String(r.id));
  const isLitCompany = String(r.name ?? "").trim().toLowerCase() === "logic intelligence technologies";
  const details = r.details && typeof r.details === "object" && !Array.isArray(r.details) ? r.details as Record<string, unknown> : {};
  return {
    id: String(r.id),
    slug: (r.slug as string) ?? String(r.id),
    name: (r.name as string) ?? "",
    logoUrl: isStoredStartupLogo
      ? `/api/directory/startups/${String(r.id)}/logo`
      : /^https?:\/\//i.test(storedLogo)
        ? storedLogo
        : isLitCompany ? "/brand/lit-logo.png" : undefined,
    directoryImageUrl: typeof r.user_id === "string" && typeof r.directory_image_path === "string"
      ? `/api/directory/startups/${String(r.id)}/photo`
      : undefined,
    industry: (r.industry as string) ?? "other",
    description: stripProposalContact(r.description as string),
    city: typeof details.city === "string" ? details.city : undefined,
    tagline: typeof details.tagline === "string" ? details.tagline : undefined,
    stage: typeof details.stage === "string" ? details.stage : undefined,
    category: typeof details.category === "string" ? details.category : undefined,
    details,
    collaboration: ((r.collaboration as string[]) ?? []) as CollaborationIntent[],
    website: (r.website as string) ?? undefined,
    founder: {
      id: founder.id ?? String(r.id),
      name: founder.name ?? "Founder",
      role: founder.role ?? "Founder",
      profileUrl: founder.profileUrl,
    },
    status: "published",
  };
}

function mapTestimonial(r: Row): Testimonial {
  return {
    id: String(r.id),
    name: (r.name as string) ?? "CSC Member",
    avatarUrl: (r.avatar_url as string) ?? undefined,
    designation: (r.designation as string) ?? "Community Member",
    quote: (r.review as string) ?? "",
    rating: (r.rating as number) ?? 5,
    createdAt: (r.created_at as string) ?? "",
    status: "published",
  };
}

export async function getLivePublishedEvents(): Promise<EventRecord[]> {
  "use cache";
  cacheLife("minutes");
  cacheTag("events");
  // Shared Redis layer inside the per-region Next cache; Supabase authoritative.
  return cachedPublic("events", "list", async () => {
    const sb = createAnonClient();
    if (!sb) return [];
    const { data } = await sb
      .from("events")
      .select("*")
      .eq("status", "published")
      .order("starts_at", { ascending: true });
    const seen = new Set<string>();
    return (data ?? [])
      .filter((r) => {
        const s = (r.settings as Record<string, unknown> | null) ?? {};
        if (s.visibility === "unlisted" || r.slug === "csc-first-online-google-meet") return false;
        const key = (r.slug || r.title || "").trim().toLowerCase();
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      })
      .map((r) => mapEvent(r as Row));
  });
}

export async function getLivePublishedStartups(): Promise<Startup[]> {
  "use cache";
  cacheLife("minutes");
  cacheTag("directory");
  const sb = createAnonClient();
  if (!sb) return [];
  const { data } = await sb
    .from("directory_startups")
    // Keep the query explicit. user_id is consumed only server-side to decide
    // whether a consent-gated founder image endpoint exists; it is discarded
    // by mapStartup and never sent to the client.
    .select("id,slug,name,logo_url,industry,description,collaboration,website,founder,status,user_id,updated_at,details,directory_image_path")
    .eq("status", "published")
    .order("updated_at", { ascending: false });
  return (data ?? []).map((r) => mapStartup(r as Row));
}

export async function getLivePublishedTestimonials(): Promise<Testimonial[]> {
  "use cache";
  cacheLife("minutes");
  cacheTag("reviews");
  const sb = createAnonClient();
  if (!sb) return [];
  const { data } = await sb
    .from("public_testimonials")
    .select("*")
    .order("created_at", { ascending: false });
  return (data ?? []).map((r) => mapTestimonial(r as Row));
}

/* --- Merged reads: live content, with dev-only fixtures as a fallback ------ */

export async function getPublicStartups(): Promise<Startup[]> {
  const live = await getLivePublishedStartups();
  if (live.length > 0) return live;
  return USE_FIXTURES ? startupFixtures.filter((s) => s.status === "published") : [];
}

export async function getPublicFeaturedStartups(limit = 3): Promise<Startup[]> {
  return (await getPublicStartups()).slice(0, limit);
}

export async function getPublicEvents(): Promise<EventRecord[]> {
  const live = await getLivePublishedEvents();
  const pool = live.length > 0 ? live : (USE_FIXTURES ? eventFixtures.filter((e) => e.status === "published") : []);
  const seen = new Set<string>();
  return pool
    .filter((e) => {
      if (e.slug === "csc-first-online-google-meet") return false;
      const key = (e.slug || e.title || "").trim().toLowerCase();
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .sort((a, b) => {
      if (a.featured && !b.featured) return -1;
      if (!a.featured && b.featured) return 1;
      return a.startsAt.localeCompare(b.startsAt);
    });
}

export async function getPublicFeaturedEvent(): Promise<EventRecord | null> {
  const events = await getPublicEvents();
  return events.find((e) => e.featured) ?? events[0] ?? null;
}

export async function getPublicUpcomingEvents(limit = 3): Promise<EventRecord[]> {
  return (await getPublicEvents()).filter((event) => event.registrationState !== "completed").slice(0, limit);
}

export async function getPublicEventBySlug(slug: string): Promise<EventRecord | null> {
  const targetSlug = slug === "csc-first-online-google-meet" ? "csc-joint-online-meeting" : slug;
  const events = await getPublicEvents();
  const matched = events.find((e) => e.slug === targetSlug);
  if (matched) return matched;

  // Direct fetch for unlisted or authorized private test events accessible by slug
  return cachedPublic("events", targetSlug, async () => {
    const sb = createAnonClient();
    if (!sb) return null;
    const { data } = await sb
      .from("events")
      .select("*")
      .eq("slug", targetSlug)
      .eq("status", "published")
      .maybeSingle();
    if (!data) return null;
    return mapEvent(data as Row);
  });
}

export async function getPublicTestimonials(): Promise<Testimonial[]> {
  const live = await getLivePublishedTestimonials();
  if (live.length > 0) return live;
  if (!USE_FIXTURES) return [];
  return testimonialFixtures
    .filter((t) => t.status === "published" && t.rating >= 1 && t.rating <= 5)
    .slice()
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

/* --- Collaborations -------------------------------------------------------- */

const COLLAB_SELECT =
  "*, collaboration_partners(participation_role, display_order, collaboration_organizations(*)), collaboration_media(*)";

function publicCollaborationAsset(path: string): string {
  const logo = path.match(/^collaboration-logos\/([0-9a-f-]{36})\.webp$/i);
  if (logo) return `/api/collaborations/logo/${logo[1]}`;
  const image = path.match(/^collaboration-featured\/([0-9a-f-]{36})\.webp$/i);
  if (image) return `/api/collaborations/media/${image[1]}`;
  return path;
}

function mapCollaboration(r: Row): Collaboration {
  const partners = ((r.collaboration_partners as Row[]) ?? [])
    .map((p) => {
      const org = (p.collaboration_organizations as Row) ?? {};
      return {
        role: (p.participation_role as string) ?? undefined,
        order: (p.display_order as number) ?? 0,
        organization: {
          id: String(org.id ?? ""),
          name: (org.name as string) ?? "",
          slug: (org.slug as string) ?? "",
          organizationType: (org.organization_type as string) ?? "community",
          description: (org.description as string) ?? undefined,
          logoPath: org.logo_path ? publicCollaborationAsset(String(org.logo_path)) : undefined,
          websiteUrl: (org.website_url as string) ?? undefined,
        },
      };
    })
    .sort((a, b) => a.order - b.order);

  const media = ((r.collaboration_media as Row[]) ?? [])
    .map((m) => ({
      id: String(m.id),
      path: publicCollaborationAsset(String(m.media_path ?? "")),
      type: (m.media_type as string) ?? "image",
      alt: (m.alt_text as string) ?? undefined,
      caption: (m.caption as string) ?? undefined,
      order: (m.display_order as number) ?? 0,
    }))
    .sort((a, b) => a.order - b.order);

  return {
    id: String(r.id),
    slug: (r.slug as string) ?? "",
    title: (r.title as string) ?? "",
    tagline: (r.tagline as string) ?? undefined,
    summary: (r.summary as string) ?? undefined,
    story: stripProposalContact(r.story as string) || undefined,
    category: (r.category as string) ?? "Collaboration",
    status: (r.status as Collaboration["status"]) ?? "completed",
    featuredImagePath: r.featured_image_path ? publicCollaborationAsset(String(r.featured_image_path)) : undefined,
    highlights: Array.isArray(r.highlights) ? (r.highlights as Collaboration["highlights"]) : [],
    eventId: (r.event_id as string) ?? undefined,
    eventDate: (r.event_date as string) ?? undefined,
    venueName: (r.venue_name as string) ?? undefined,
    venueAddress: (r.venue_address as string) ?? undefined,
    seoTitle: (r.seo_title as string) ?? undefined,
    metaDescription: (r.meta_description as string) ?? undefined,
    publishedAt: (r.published_at as string) ?? undefined,
    partners,
    media,
  };
}

export async function getPublicCollaborations(): Promise<Collaboration[]> {
  "use cache";
  cacheLife("minutes");
  cacheTag("collaborations");
  return cachedPublic("collaborations", "list", async () => {
    const sb = createAnonClient();
    if (!sb) return [];
    const { data } = await sb
      .from("collaborations")
      .select(COLLAB_SELECT)
      .eq("publication_status", "published")
      .order("published_at", { ascending: false });
    return (data ?? []).map((r) => mapCollaboration(r as Row));
  });
}

export async function getCollaborationBySlug(
  slug: string,
): Promise<Collaboration | null> {
  "use cache";
  cacheLife("minutes");
  cacheTag("collaborations");
  return cachedPublic("collaborations", slug, async () => {
    const sb = createAnonClient();
    if (!sb) return null;
    const { data } = await sb
      .from("collaborations")
      .select(COLLAB_SELECT)
      .eq("publication_status", "published")
      .eq("slug", slug)
      .maybeSingle();
    return data ? mapCollaboration(data as Row) : null;
  });
}
