import { WHATSAPP_SENDING_ENABLED } from "@/lib/whatsapp/sending";
import Link from "next/link";
import { connection } from "next/server";
import {
  ArrowRight,
  CalendarDays,
  CreditCard,
  FileCheck,
  ScanLine,
  Star,
  Users,
  Building2,
  MessagesSquare,
  ClipboardList,
  ScrollText,
  ShieldCheck,
  BookOpen,
  Target,
  Newspaper,
  CheckCircle2,
  AlertCircle,
  PhoneCall,
  Sparkles,
  Activity,
  FileSignature,
  ExternalLink,
  MapPin,
  Clock,
  UserCheck,
  Handshake,
  Mail,
} from "lucide-react";
import { AdminPageHeader } from "@/components/admin/admin-page-header";
import { can, requireAdminPage } from "@/lib/admin/gate";
import { loadActivity } from "@/lib/admin/activity";
import { adminServices } from "@/lib/admin/services";
import { roleLabels } from "@/lib/admin/permissions";
import { listCommunityUpdatesAdmin } from "@/lib/admin/cms";
import { countOpenContactMessages } from "@/lib/services/contact-messages";
import { getCommunitySummary } from "@/lib/community-data/service";
import { agreementsTable, type DigitalAgreementRow } from "@/lib/agreements/db";
import { createAdminClient } from "@/lib/supabase/admin";
import { read } from "@/lib/supabase/read";
import { siteConfig } from "@/lib/content/site";
import { formatDateTime, formatEventDate, formatEventTime } from "@/lib/format";
import type { AdminEventRow } from "@/types/admin";

export const metadata = { title: "Dashboard" };

interface WorkspaceModule {
  permission: Parameters<typeof can>[1];
  label: string;
  href: string;
  Icon: React.ComponentType<{ className?: string }>;
  description: string;
  sector: "community" | "events" | "operations" | "platform";
}

const modules: WorkspaceModule[] = [
  // Sector 2: Community & Founders
  { permission: "members.read", label: "Members", href: "/admin/members", Icon: Users, description: "Every member account with its membership status and member number.", sector: "community" },
  { permission: "members.approve", label: "Membership Claims", href: "/admin/membership-claims", Icon: FileCheck, description: "Membership applications. They are approved automatically after about five minutes, or earlier by you.", sector: "community" },
  { permission: "members.read", label: "Community Data", href: "/admin/community-data", Icon: UserCheck, description: "Answers from the community survey, with a CSV export.", sector: "community" },
  { permission: "directory.manage", label: "Startups", href: "/admin/startups", Icon: Building2, description: "Startups sent in for the directory. Review them, then publish or archive them.", sector: "community" },
  { permission: "directory.manage", label: "Startup Revisions", href: "/admin/startups/revisions", Icon: FileCheck, description: "Changes that founders made to a published startup, compared side by side for approval.", sector: "community" },
  { permission: "settings.read", label: "Digital Agreements", href: "/admin/agreements", Icon: FileSignature, description: "Create agreements, send them for signing and download the signed PDFs.", sector: "community" },

  // Sector 3: Events & Gatherings
  { permission: "events.update", label: "Events", href: "/admin/events", Icon: CalendarDays, description: "Create, edit, publish and cancel events.", sector: "events" },
  { permission: "registrations.read", label: "Registrations", href: "/admin/registrations", Icon: ClipboardList, description: "Everyone who booked an event, with the status and the event pass.", sector: "events" },
  { permission: "attendance.scan", label: "Check-in", href: "/admin/check-in", Icon: ScanLine, description: "Scan the QR code on an event pass at the entrance.", sector: "events" },
  { permission: "registrations.read", label: "Attendance", href: "/admin/attendance", Icon: ClipboardList, description: "Who came to each event, with the check-in time.", sector: "events" },

  // Sector 4: Operations & Content
  { permission: "consultations.manage", label: "Consultations", href: "/admin/consultations", Icon: MessagesSquare, description: "Requests for a consultation. Approve them and set the meeting time.", sector: "operations" },
  { permission: "reviews.moderate", label: "Reviews", href: "/admin/reviews", Icon: Star, description: "Member reviews. Only approved reviews appear on the website.", sector: "operations" },
  { permission: "content.manage", label: "Updates & Highlights", href: "/admin/updates", Icon: Newspaper, description: "News, event highlights and announcements, plus the texts on the homepage and the About page.", sector: "operations" },
  { permission: "content.manage", label: "Resources", href: "/admin/resources", Icon: BookOpen, description: "Guides and documents for founders.", sector: "operations" },
  { permission: "content.manage", label: "Opportunities", href: "/admin/opportunities", Icon: Target, description: "Openings, grants and programmes shown to members.", sector: "operations" },
  { permission: "content.manage", label: "Collaborations", href: "/admin/collaborations", Icon: Handshake, description: "Partner organizations and the collaboration pages on the website.", sector: "operations" },

  // Sector 5: Platform & Security
  { permission: "payments.verify", label: "Payments", href: "/admin/payments", Icon: CreditCard, description: "Ticket payments, event expenses and the equal split between the organizations.", sector: "platform" },
  { permission: "members.read", label: "WhatsApp Agent", href: "/admin/whatsapp-agent", Icon: PhoneCall, description: "Messages sent and received, support requests and the knowledge base.", sector: "platform" },
  { permission: "settings.read", label: "Email & PDF Studio", href: "/admin/studio", Icon: Mail, description: "Preview every email, agreement, receipt and report with sample details.", sector: "platform" },
  { permission: "settings.read", label: "Maintenance Controls", href: "/admin/maintenance", Icon: Activity, description: "The live status of every connected service, and the switch for maintenance mode.", sector: "platform" },
  { permission: "audit.read", label: "Activity Log", href: "/admin/audit-logs", Icon: ScrollText, description: "Who did what and when: downloads, access, settings, agreements, payments and events.", sector: "platform" },
  { permission: "roles.manage", label: "Roles & Permissions", href: "/admin/roles", Icon: ShieldCheck, description: "Administrators, their roles and their invitations.", sector: "platform" },
];

const agreementStatus: Record<DigitalAgreementRow["status"], { label: string; className: string }> = {
  signed: { label: "Signed", className: "text-emerald-700" },
  sent: { label: "Waiting for signature", className: "text-amber-700" },
  opened: { label: "Opened, not signed", className: "text-amber-700" },
  draft: { label: "Draft", className: "text-brand-muted" },
  voided: { label: "Cancelled", className: "text-brand-muted" },
  expired: { label: "Link expired", className: "text-red-700" },
};

function eventStatus(event: AdminEventRow): { label: string; className: string } {
  if (event.status === "cancelled") return { label: "Cancelled", className: "bg-red-50 text-red-800 ring-red-200" };
  if (event.status === "draft") return { label: "Draft", className: "bg-amber-50 text-amber-800 ring-amber-200" };
  if (event.status === "archived") return { label: "Archived", className: "bg-brand-cloud text-brand-secondary ring-brand-border" };
  if (event.isCompleted) return { label: "Completed", className: "bg-brand-cloud text-brand-secondary ring-brand-border" };
  return { label: "Published", className: "bg-emerald-50 text-emerald-800 ring-emerald-200" };
}

export default async function AdminOverview() {
  await connection();
  const ctx = await requireAdminPage();
  const isDemo = ctx.mode === "preview";
  const title = ctx.mode === "preview" ? "Super Admin Overview" : ctx.roles.map((role) => roleLabels[role]).join(" · ");
  // A number that could not be read is named above the figures. A silent zero would look like "nothing to do".
  const missing: string[] = [];
  const add = async <T,>(permission: Parameters<typeof can>[1], what: string, run: () => Promise<T>): Promise<T | null> => {
    if (!can(ctx, permission)) return null;
    try {
      const result = await run();
      if (result && typeof result === "object" && "ok" in result && !result.ok) missing.push(what);
      return result;
    } catch (error) {
      console.error("[admin] dashboard:", what, error instanceof Error ? error.message : error);
      missing.push(what);
      return null;
    }
  };

  const adminClient = createAdminClient();

  const [
    members,
    claims,
    startups,
    events,
    registrations,
    consultations,
    payments,
    reviews,
    updates,
    audit,
    agreements,
    subscribers,
    recentSubscribersList,
    openMessages,
  ] = await Promise.all([
    add("members.read", "members", () => adminServices.listMembers()),
    add("members.approve", "membership applications", () => adminServices.listClaims()),
    add("directory.manage", "startups", () => adminServices.listStartups()),
    add("events.update", "events", () => adminServices.listEvents()),
    add("registrations.read", "registrations", () => adminServices.listRegistrations()),
    add("consultations.manage", "consultations", () => adminServices.listConsultations()),
    add("payments.verify", "payments", () => adminServices.listPayments()),
    add("reviews.moderate", "reviews", () => adminServices.listReviews()),
    add("content.manage", "updates", () => listCommunityUpdatesAdmin()),
    add("audit.read", "the activity log", () => loadActivity({ pageSize: 4 })),
    add("settings.read", "agreements", async () => (await read(agreementsTable().select("*").order("created_at", { ascending: false }))) as DigitalAgreementRow[]),
    add("members.read", "community data", () => getCommunitySummary()),
    add("members.read", "community data", () => read(adminClient
      .from("csc_members")
      .select("id, full_name, email, member_category, city, created_at")
      .order("created_at", { ascending: false })
      .limit(6))),
    add("consultations.manage", "contact messages", () => countOpenContactMessages()),
  ]);

  // Member metrics
  const memberList = members?.ok ? members.data : [];
  const totalMembers = memberList.length;
  const activeMembers = memberList.filter((m) => m.status === "active").length;
  const pendingClaims = claims?.ok
    ? claims.data.filter((row) => ["claim_submitted", "pending_verification"].includes(row.status)).length
    : 0;

  // Community Subscribers metrics
  const totalSubscribers = subscribers?.total ?? 0;
  const recentSubscribers = recentSubscribersList ?? [];
  const ideaStageSubs = subscribers?.ideaStage ?? 0;
  const startupFounderSubs = subscribers?.startupFounder ?? 0;
  const businessSubs = subscribers?.establishedBusiness ?? 0;

  // Startup metrics
  const startupList = startups?.ok ? startups.data : [];
  const totalStartups = startupList.length;
  const publishedStartups = startupList.filter((s) => s.status === "published").length;
  const pendingStartups = startupList.filter((s) => ["pending", "pending_approval"].includes(s.status as string)).length;

  // Event metrics
  const eventList = events?.ok ? events.data : [];
  const publishedEvents = eventList.filter((e) => e.status === "published").length;

  // Registration metrics
  const regList = registrations?.ok ? registrations.data : [];
  const totalRegistrations = regList.length;
  const confirmedRegistrations = regList.filter((r) => r.status === "confirmed" || r.status === "checked_in").length;
  const pendingRegistrations = regList.filter((r) => ["pending", "pending_approval"].includes(r.status)).length;

  // Consultation metrics
  const consultList = consultations?.ok ? consultations.data : [];
  const totalConsultations = consultList.length;
  const pendingConsultations = consultList.filter((c) => ["submitted", "under_review"].includes(c.status)).length;

  const pendingMessages = openMessages ?? 0;

  // Payment metrics
  const paymentList = payments?.ok ? payments.data : [];
  const pendingPayments = paymentList.filter((payment) => payment.status === "needs_attention").length;
  const verifiedPayments = paymentList.filter((payment) => payment.status === "confirmed").length;

  // Review metrics
  const reviewList = reviews?.ok ? reviews.data : [];
  const pendingReviews = reviewList.filter((r) => r.status === "submitted").length;

  // Agreements metrics
  const agreementList = agreements ?? [];
  const totalAgreements = agreementList.length;
  const signedAgreements = agreementList.filter((a) => a.status === "signed").length;

  // Updates & Highlights, and audit metrics
  const publishedUpdates = (updates ?? []).filter((update) => update.status === "published").length;
  const auditList = audit?.entries ?? [];
  const auditCount = audit?.total ?? 0;

  // Total pending items requiring moderator review
  const totalActionRequired =
    pendingClaims + pendingStartups + pendingRegistrations + pendingConsultations + pendingPayments + pendingReviews + pendingMessages;
  // The first queue that has something waiting.
  const nextQueue = [
    { count: pendingClaims, href: "/admin/membership-claims" },
    { count: pendingMessages, href: "/admin/consultations?view=messages" },
    { count: pendingConsultations, href: "/admin/consultations" },
    { count: pendingStartups, href: "/admin/startups" },
    { count: pendingRegistrations, href: "/admin/registrations" },
    { count: pendingPayments, href: "/admin/payments" },
    { count: pendingReviews, href: "/admin/reviews" },
  ].find((queue) => queue.count > 0)?.href ?? "/admin";

  // Member persona distribution for Sector 1 visual bar
  const founderCount = memberList.filter(
    (m) =>
      m.designation?.toLowerCase().includes("founder") ||
      m.designation?.toLowerCase().includes("ceo") ||
      Boolean(m.startup)
  ).length;
  const techCount = memberList.filter(
    (m) =>
      m.designation?.toLowerCase().includes("engineer") ||
      m.designation?.toLowerCase().includes("developer") ||
      m.designation?.toLowerCase().includes("tech") ||
      m.designation?.toLowerCase().includes("cto")
  ).length;
  const mentorCount = memberList.filter(
    (m) =>
      m.designation?.toLowerCase().includes("mentor") ||
      m.designation?.toLowerCase().includes("advisor") ||
      m.designation?.toLowerCase().includes("investor")
  ).length;
  const otherCount = Math.max(0, totalMembers - (founderCount + techCount + mentorCount));

  const founderPct = totalMembers ? Math.round((founderCount / totalMembers) * 100) : 0;
  const techPct = totalMembers ? Math.round((techCount / totalMembers) * 100) : 0;
  const mentorPct = totalMembers ? Math.round((mentorCount / totalMembers) * 100) : 0;
  const otherPct = Math.max(0, 100 - (founderPct + techPct + mentorPct));

  const allowedModules = modules.filter((item) => can(ctx, item.permission));
  const hasSector = (sector: string) => allowedModules.some((item) => item.sector === sector);
  const checkinOnly = can(ctx, "attendance.scan") && !can(ctx, "events.update") && !can(ctx, "registrations.read");

  return (
    <>
      <AdminPageHeader
        title={checkinOnly ? "Event Check-In Desk" : `${title || "Administrator"} Dashboard`}
        description={
          checkinOnly
            ? "Scan and verify CSC event tickets in real-time."
            : "What needs your attention, the current numbers of the community, and every workspace you can open."
        }
        isDemo={isDemo}
      />

      {/* ========================================================================= */}
      {/* SECTOR 1: EXECUTIVE TELEMETRY & GLOBAL KPIS                              */}
      {/* ========================================================================= */}
      <section className="mt-6 flex flex-col gap-6">
        {missing.length ? (
          <p role="alert" className="rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">
            Some numbers could not be loaded: {[...new Set(missing)].join(", ")}. They are shown as 0 below. Please reload the page.
          </p>
        ) : null}
        {/* Moderation Queue Alert Banner */}
        <div>
          {totalActionRequired > 0 ? (
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-2xl border border-amber-200 bg-amber-50/90 p-4 sm:p-5 shadow-xs">
              <div className="flex items-center gap-3">
                <span className="flex size-9 items-center justify-center rounded-xl bg-amber-500 text-white shrink-0">
                  <AlertCircle className="size-5" />
                </span>
                <div>
                  <h3 className="text-sm font-bold text-amber-950">
                    {totalActionRequired} {totalActionRequired === 1 ? "item is" : "items are"} waiting for you
                  </h3>
                  <p className="text-xs text-amber-800">
                    {[
                      [pendingClaims, "membership application"],
                      [pendingMessages, "contact message"],
                      [pendingConsultations, "consultation request"],
                      [pendingStartups, "startup"],
                      [pendingRegistrations, "event registration"],
                      [pendingPayments, "payment"],
                      [pendingReviews, "review"],
                    ].filter(([count]) => Number(count) > 0).map(([count, name]) => `${count} ${name}${count === 1 ? "" : "s"}`).join(", ")}
                  </p>
                </div>
              </div>
              <Link
                href={nextQueue}
                className="inline-flex shrink-0 items-center gap-1.5 self-start sm:self-auto rounded-xl bg-amber-600 px-4 py-2 text-xs font-semibold text-white shadow-xs hover:bg-amber-700 transition"
              >
                Open &rarr;
              </Link>
            </div>
          ) : (
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-2xl border border-emerald-200 bg-emerald-50/70 p-4 sm:p-5 shadow-xs">
              <div className="flex items-center gap-3">
                <span className="flex size-9 items-center justify-center rounded-xl bg-emerald-600 text-white shrink-0">
                  <CheckCircle2 className="size-5" />
                </span>
                <div>
                  <h3 className="text-sm font-bold text-emerald-950">All review queues are clear</h3>
                  <p className="text-xs text-emerald-800">
                    Nothing is waiting for review right now.
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2 self-start sm:self-auto">
                <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-100 px-3 py-1 text-xs font-semibold text-emerald-800">
                  <PhoneCall className="size-3 text-emerald-700" /> WhatsApp: {siteConfig.social.whatsappAgentPhone}
                </span>
              </div>
            </div>
          )}
        </div>

        {/* 10 Dual-Stat Live KPI Cards */}
        <div>
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-xs font-bold uppercase tracking-wider text-brand-accent">
              Sector 1: Key Numbers
            </h2>
            <span className="text-xs text-brand-muted font-medium">Live</span>
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5">
            {/* 1. Members */}
            {can(ctx, "members.read") ? (
              <Link
                href="/admin/members"
                className="group flex flex-col justify-between rounded-2xl bg-brand-white p-4 ring-1 ring-brand-border transition hover:bg-brand-purple/20 hover:shadow-xs"
              >
                <div className="flex items-center justify-between">
                  <span className="text-2xl sm:text-3xl font-extrabold text-brand-ink tabular-nums">
                    {totalMembers}
                  </span>
                  <Users className="size-4 text-brand-muted group-hover:text-brand-accent transition-colors" />
                </div>
                <div className="mt-2">
                  <span className="block text-xs font-bold text-brand-ink">Community Members</span>
                  <span className="text-[11px] text-emerald-600 font-semibold">
                    {activeMembers} Active · {pendingClaims} Pending
                  </span>
                </div>
              </Link>
            ) : null}

            {/* 2. Subscribers */}
            {can(ctx, "members.read") ? (
              <Link
                href="/admin/community-data"
                className="group flex flex-col justify-between rounded-2xl bg-brand-white p-4 ring-1 ring-brand-border transition hover:bg-brand-purple/20 hover:shadow-xs"
              >
                <div className="flex items-center justify-between">
                  <span className="text-2xl sm:text-3xl font-extrabold text-brand-ink tabular-nums">
                    {totalSubscribers}
                  </span>
                  <UserCheck className="size-4 text-brand-muted group-hover:text-brand-accent transition-colors" />
                </div>
                <div className="mt-2">
                  <span className="block text-xs font-bold text-brand-ink">Community Subscribers</span>
                  <span className="text-[11px] text-emerald-600 font-semibold">
                    Survey Audience
                  </span>
                </div>
              </Link>
            ) : null}

            {/* 3. Startups */}
            {can(ctx, "directory.manage") ? (
              <Link
                href="/admin/startups"
                className="group flex flex-col justify-between rounded-2xl bg-brand-white p-4 ring-1 ring-brand-border transition hover:bg-brand-purple/20 hover:shadow-xs"
              >
                <div className="flex items-center justify-between">
                  <span className="text-2xl sm:text-3xl font-extrabold text-brand-ink tabular-nums">
                    {totalStartups}
                  </span>
                  <Building2 className="size-4 text-brand-muted group-hover:text-brand-accent transition-colors" />
                </div>
                <div className="mt-2">
                  <span className="block text-xs font-bold text-brand-ink">Startup Directory</span>
                  <span className="text-[11px] text-emerald-600 font-semibold">
                    {publishedStartups} Published · {pendingStartups} in Review
                  </span>
                </div>
              </Link>
            ) : null}

            {/* 4. Events */}
            {can(ctx, "events.update") ? (
              <Link
                href="/admin/events"
                className="group flex flex-col justify-between rounded-2xl bg-brand-white p-4 ring-1 ring-brand-border transition hover:bg-brand-purple/20 hover:shadow-xs"
              >
                <div className="flex items-center justify-between">
                  <span className="text-2xl sm:text-3xl font-extrabold text-brand-ink tabular-nums">
                    {publishedEvents}
                  </span>
                  <CalendarDays className="size-4 text-brand-muted group-hover:text-brand-accent transition-colors" />
                </div>
                <div className="mt-2">
                  <span className="block text-xs font-bold text-brand-ink">Published Events</span>
                  <span className="text-[11px] text-brand-accent font-semibold">
                    Shown on the website
                  </span>
                </div>
              </Link>
            ) : null}

            {/* 5. Legal Agreements */}
            {can(ctx, "settings.read") ? (
              <Link
                href="/admin/agreements"
                className="group flex flex-col justify-between rounded-2xl bg-brand-white p-4 ring-1 ring-brand-border transition hover:bg-brand-purple/20 hover:shadow-xs"
              >
                <div className="flex items-center justify-between">
                  <span className="text-2xl sm:text-3xl font-extrabold text-brand-ink tabular-nums">
                    {totalAgreements}
                  </span>
                  <FileSignature className="size-4 text-brand-muted group-hover:text-brand-accent transition-colors" />
                </div>
                <div className="mt-2">
                  <span className="block text-xs font-bold text-brand-ink">Legal Agreements</span>
                  <span className="text-[11px] text-emerald-600 font-semibold">
                    {signedAgreements} Signed
                  </span>
                </div>
              </Link>
            ) : null}

            {/* 6. Registrations */}
            {can(ctx, "registrations.read") ? (
              <Link
                href="/admin/registrations"
                className="group flex flex-col justify-between rounded-2xl bg-brand-white p-4 ring-1 ring-brand-border transition hover:bg-brand-purple/20 hover:shadow-xs"
              >
                <div className="flex items-center justify-between">
                  <span className="text-2xl sm:text-3xl font-extrabold text-brand-ink tabular-nums">
                    {totalRegistrations}
                  </span>
                  <ClipboardList className="size-4 text-brand-muted group-hover:text-brand-accent transition-colors" />
                </div>
                <div className="mt-2">
                  <span className="block text-xs font-bold text-brand-ink">Registrations</span>
                  <span className="text-[11px] text-emerald-600 font-semibold">
                    {confirmedRegistrations} Confirmed · {pendingRegistrations} Pending
                  </span>
                </div>
              </Link>
            ) : null}

            {/* 7. Consultations */}
            {can(ctx, "consultations.manage") ? (
              <Link
                href="/admin/consultations"
                className="group flex flex-col justify-between rounded-2xl bg-brand-white p-4 ring-1 ring-brand-border transition hover:bg-brand-purple/20 hover:shadow-xs"
              >
                <div className="flex items-center justify-between">
                  <span className="text-2xl sm:text-3xl font-extrabold text-brand-ink tabular-nums">
                    {totalConsultations}
                  </span>
                  <MessagesSquare className="size-4 text-brand-muted group-hover:text-brand-accent transition-colors" />
                </div>
                <div className="mt-2">
                  <span className="block text-xs font-bold text-brand-ink">Founder Consultations</span>
                  <span className="text-[11px] text-brand-secondary font-medium">
                    {pendingConsultations} Pending Review
                  </span>
                </div>
              </Link>
            ) : null}

            {/* 8. Payments */}
            {can(ctx, "payments.verify") ? (
              <Link
                href="/admin/payments"
                className="group flex flex-col justify-between rounded-2xl bg-brand-white p-4 ring-1 ring-brand-border transition hover:bg-brand-purple/20 hover:shadow-xs"
              >
                <div className="flex items-center justify-between">
                  <span className="text-2xl sm:text-3xl font-extrabold text-brand-ink tabular-nums">
                    {pendingPayments}
                  </span>
                  <CreditCard className="size-4 text-brand-muted group-hover:text-brand-accent transition-colors" />
                </div>
                <div className="mt-2">
                  <span className="block text-xs font-bold text-brand-ink">Payments Awaiting</span>
                  <span className="text-[11px] text-brand-secondary font-medium">
                    {verifiedPayments} Confirmed Payments
                  </span>
                </div>
              </Link>
            ) : null}

            {/* 9. Updates & Highlights */}
            {can(ctx, "content.manage") ? (
              <Link
                href="/admin/updates"
                className="group flex flex-col justify-between rounded-2xl bg-brand-white p-4 ring-1 ring-brand-border transition hover:bg-brand-purple/20 hover:shadow-xs"
              >
                <div className="flex items-center justify-between">
                  <span className="text-2xl sm:text-3xl font-extrabold text-brand-ink tabular-nums">
                    {publishedUpdates}
                  </span>
                  <Newspaper className="size-4 text-brand-muted group-hover:text-brand-accent transition-colors" />
                </div>
                <div className="mt-2">
                  <span className="block text-xs font-bold text-brand-ink">Updates &amp; Highlights</span>
                  <span className="text-[11px] text-brand-accent font-semibold">
                    Shown on the website
                  </span>
                </div>
              </Link>
            ) : null}

            {/* 10. Activity Log */}
            {can(ctx, "audit.read") ? (
              <Link
                href="/admin/audit-logs"
                className="group flex flex-col justify-between rounded-2xl bg-brand-white p-4 ring-1 ring-brand-border transition hover:bg-brand-purple/20 hover:shadow-xs"
              >
                <div className="flex items-center justify-between">
                  <span className="text-2xl sm:text-3xl font-extrabold text-brand-ink tabular-nums">
                    {auditCount}
                  </span>
                  <ScrollText className="size-4 text-brand-muted group-hover:text-brand-accent transition-colors" />
                </div>
                <div className="mt-2">
                  <span className="block text-xs font-bold text-brand-ink">Activity Log</span>
                  <span className="text-[11px] text-brand-muted font-normal">
                    Who did what
                  </span>
                </div>
              </Link>
            ) : null}
          </div>
        </div>

        {/* Visual Charts & Infrastructure Health Gauges */}
        <div className="grid gap-5 lg:grid-cols-3">
          {/* Graph 1: Member Persona Distribution */}
          {can(ctx, "members.read") ? (
            <div className="flex flex-col justify-between rounded-3xl border border-brand-border bg-brand-white p-6 shadow-xs lg:col-span-2">
              <div>
                <div className="flex items-center justify-between">
                  <div>
                    <span className="text-xs font-bold uppercase tracking-wider text-brand-accent">
                      Ecosystem Composition
                    </span>
                    <h3 className="text-lg font-bold text-brand-ink mt-0.5">
                      Member Persona &amp; Track Distribution
                    </h3>
                  </div>
                  <span className="text-xs font-semibold text-brand-ink bg-brand-cloud px-3 py-1 rounded-full">
                    {totalMembers} Total Members
                  </span>
                </div>

                {/* Segmented Color Bar Graph */}
                <div className="mt-5">
                  <div className="flex h-4 w-full overflow-hidden rounded-full bg-brand-cloud">
                    <div
                      style={{ width: `${Math.max(5, founderPct)}%` }}
                      className="bg-brand-ink transition-all duration-500"
                      title={`Founders: ${founderCount} (${founderPct}%)`}
                    />
                    <div
                      style={{ width: `${Math.max(5, techPct)}%` }}
                      className="bg-brand-accent transition-all duration-500"
                      title={`Engineers & Builders: ${techCount} (${techPct}%)`}
                    />
                    <div
                      style={{ width: `${Math.max(5, mentorPct)}%` }}
                      className="bg-emerald-500 transition-all duration-500"
                      title={`Mentors & Advisors: ${mentorCount} (${mentorPct}%)`}
                    />
                    <div
                      style={{ width: `${Math.max(5, otherPct)}%` }}
                      className="bg-amber-400 transition-all duration-500"
                      title={`Other Members: ${otherCount} (${otherPct}%)`}
                    />
                  </div>

                  {/* Legend & Stats */}
                  <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4 pt-3 border-t border-brand-border/60">
                    <div className="flex items-center gap-2">
                      <span className="size-3 rounded-full bg-brand-ink shrink-0" />
                      <div>
                        <span className="block text-xs font-bold text-brand-ink">{founderCount} Founders</span>
                        <span className="text-[11px] text-brand-muted">{founderPct}% of community</span>
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      <span className="size-3 rounded-full bg-brand-accent shrink-0" />
                      <div>
                        <span className="block text-xs font-bold text-brand-ink">{techCount} Builders</span>
                        <span className="text-[11px] text-brand-muted">{techPct}% Engineers &amp; AI</span>
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      <span className="size-3 rounded-full bg-emerald-500 shrink-0" />
                      <div>
                        <span className="block text-xs font-bold text-brand-ink">{mentorCount} Mentors</span>
                        <span className="text-[11px] text-brand-muted">{mentorPct}% Advisors</span>
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      <span className="size-3 rounded-full bg-amber-400 shrink-0" />
                      <div>
                        <span className="block text-xs font-bold text-brand-ink">{otherCount} Operators</span>
                        <span className="text-[11px] text-brand-muted">{otherPct}% Enablers</span>
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              <div className="mt-6 flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-brand-cloud/40 p-4 text-xs text-brand-secondary border border-brand-border/60">
                <span className="flex items-center gap-1.5 font-semibold text-brand-ink">
                  <Sparkles className="size-3.5 text-brand-accent" /> Automatic Approval
                </span>
                <span>Membership applications are approved automatically after about five minutes.</span>
              </div>
            </div>
          ) : null}

          {/* Graph 2: Infrastructure Telemetry Gauges */}
          {can(ctx, "settings.read") ? (
            <div className="flex flex-col justify-between rounded-3xl border border-brand-border bg-brand-white p-6 shadow-xs">
              <div>
                <span className="text-xs font-bold uppercase tracking-wider text-brand-accent">
                  Platform Telemetry
                </span>
                <h3 className="text-lg font-bold text-brand-ink mt-0.5">
                  Platform Status
                </h3>

                <div className="mt-4 space-y-3 text-xs">
                  <div className="flex items-center justify-between rounded-2xl border border-brand-border/60 bg-brand-cloud/30 p-3">
                    <div className="flex items-center gap-2.5">
                      <span className="flex size-7 items-center justify-center rounded-lg bg-emerald-100 text-emerald-800 font-bold">
                        ✓
                      </span>
                      <div>
                        <span className="block font-bold text-brand-ink">Membership Approval</span>
                        <span className="text-[11px] text-brand-secondary">Automatic, after about five minutes</span>
                      </div>
                    </div>
                    <span className="font-semibold text-emerald-600">Active</span>
                  </div>

                  <div className="flex items-center justify-between rounded-2xl border border-brand-border/60 bg-brand-cloud/30 p-3">
                    <div className="flex items-center gap-2.5">
                      <PhoneCall className="size-4 text-emerald-600 ml-1" />
                      <div>
                        <span className="block font-bold text-brand-ink">WhatsApp Messages</span>
                        <span className="text-[11px] text-brand-secondary">{siteConfig.social.whatsappAgentPhone}</span>
                      </div>
                    </div>
                    <span className={WHATSAPP_SENDING_ENABLED ? "font-semibold text-emerald-600" : "font-semibold text-brand-muted"}>{WHATSAPP_SENDING_ENABLED ? "On" : "Not connected"}</span>
                  </div>

                  <div className="flex items-center justify-between rounded-2xl border border-brand-border/60 bg-brand-cloud/30 p-3">
                    <div className="flex items-center gap-2.5">
                      <ShieldCheck className="size-4 text-brand-accent ml-1" />
                      <div>
                        <span className="block font-bold text-brand-ink">Row-Level Security (RLS)</span>
                        <span className="text-[11px] text-brand-secondary">PostgreSQL policies</span>
                      </div>
                    </div>
                    <span className="font-semibold text-brand-accent">Enforced</span>
                  </div>

                  <div className="flex items-center justify-between rounded-2xl border border-brand-border/60 bg-brand-cloud/30 p-3">
                    <div className="flex items-center gap-2.5">
                      <FileSignature className="size-4 text-brand-ink ml-1" />
                      <div>
                        <span className="block font-bold text-brand-ink">Digital Agreements</span>
                        <span className="text-[11px] text-brand-secondary">Signed electronically</span>
                      </div>
                    </div>
                    <span className="font-semibold text-brand-ink">{signedAgreements} of {totalAgreements} signed</span>
                  </div>
                </div>
              </div>

              <div className="mt-4 pt-3 border-t border-brand-border/60 flex items-center justify-between text-xs text-brand-muted">
                <span>Platform Technology Partner</span>
                <span className="font-bold text-brand-ink">Logic Intelligence Technologies</span>
              </div>
            </div>
          ) : null}
        </div>
      </section>

      {/* ========================================================================= */}
      {/* SECTOR 2: COMMUNITY & FOUNDER OPERATIONS                                  */}
      {/* ========================================================================= */}
      {hasSector("community") ? (
        <section className="mt-12 flex flex-col gap-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-brand-border pb-3">
            <div>
              <span className="text-xs font-bold uppercase tracking-wider text-brand-accent">Sector 2</span>
              <h2 className="text-xl font-bold tracking-tight text-brand-ink mt-0.5">
                Community &amp; Founder Operations
              </h2>
            </div>
            {can(ctx, "members.read") ? (
              <Link
                href="/admin/community-data"
                className="text-xs font-semibold text-brand-accent hover:underline flex items-center gap-1"
              >
                Manage all {totalSubscribers} subscribers in Community Data &rarr;
              </Link>
            ) : null}
          </div>

          {/* Live Community Subscribers Preview Table */}
          {can(ctx, "members.read") ? (
            <div className="rounded-3xl border border-brand-border bg-brand-white p-6 shadow-xs">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-4">
                <div>
                  <h3 className="text-base font-bold text-brand-ink">
                    Latest Survey Answers ({totalSubscribers} in total)
                  </h3>
                  <p className="text-xs text-brand-secondary mt-0.5">
                    The six newest answers to the community survey.
                  </p>
                </div>
                <div className="flex items-center gap-2 text-xs">
                  <span className="rounded-full bg-brand-cloud px-3 py-1 font-semibold text-brand-ink">
                    {ideaStageSubs} Idea Stage
                  </span>
                  <span className="rounded-full bg-emerald-50 px-3 py-1 font-semibold text-emerald-800">
                    {startupFounderSubs} Founders
                  </span>
                  <span className="rounded-full bg-purple-50 px-3 py-1 font-semibold text-purple-800">
                    {businessSubs} Business
                  </span>
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-brand-border bg-brand-cloud/40 font-semibold text-brand-ink">
                    <tr>
                      <th className="p-3">Name</th>
                      <th className="p-3">Email</th>
                      <th className="p-3">Category</th>
                      <th className="p-3">City</th>
                      <th className="p-3">Received</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-brand-border/60">
                    {recentSubscribers.map((sub) => (
                      <tr key={sub.id} className="hover:bg-brand-cloud/20 transition-colors">
                        <td className="p-3 font-bold text-brand-ink">{sub.full_name || "—"}</td>
                        <td className="p-3 text-brand-secondary font-mono">{sub.email || "—"}</td>
                        <td className="p-3">
                          <span className="inline-block rounded-full bg-brand-cloud px-2.5 py-0.5 text-[11px] font-semibold text-brand-accent">
                            {sub.member_category || "Not given"}
                          </span>
                        </td>
                        <td className="p-3 text-brand-secondary">{sub.city || "Not given"}</td>
                        <td className="p-3 whitespace-nowrap text-brand-secondary">{sub.created_at ? formatDateTime(sub.created_at) : "Not known"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="mt-4 pt-3 border-t border-brand-border/60 flex flex-wrap items-center justify-between gap-2 text-xs text-brand-muted">
                <span>All answers and the CSV export are in Community Data.</span>
                <Link
                  href="/admin/community-data"
                  className="font-semibold text-brand-accent hover:underline flex items-center gap-1"
                >
                  Open Community Data <ArrowRight className="size-3" />
                </Link>
              </div>
            </div>
          ) : null}

          {/* Sector 2 Authorized Workspace Cards */}
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {allowedModules
              .filter((m) => m.sector === "community")
              .map(({ Icon, ...item }) => (
                <Link
                  key={item.href}
                  href={item.href}
                  className="group flex flex-col justify-between rounded-2xl bg-brand-white p-5 ring-1 border-brand-border ring-brand-border/60 transition hover:-translate-y-0.5 hover:shadow-xs hover:border-brand-ink/30"
                >
                  <div>
                    <span className="flex size-9 items-center justify-center rounded-xl bg-brand-purple/40 text-brand-ink">
                      <Icon className="size-4" />
                    </span>
                    <h4 className="mt-3 font-bold text-brand-ink text-sm">{item.label}</h4>
                    <p className="mt-1 text-xs leading-relaxed text-brand-secondary">{item.description}</p>
                  </div>
                  <span className="mt-4 inline-flex items-center gap-1 text-xs font-semibold text-brand-accent">
                    Open workspace <ArrowRight className="size-3 transition group-hover:translate-x-1" />
                  </span>
                </Link>
              ))}
          </div>
        </section>
      ) : null}

      {/* ========================================================================= */}
      {/* SECTOR 3: EVENTS, TICKETING & QR CHECK-IN OPERATIONS                      */}
      {/* ========================================================================= */}
      {hasSector("events") ? (
        <section className="mt-12 flex flex-col gap-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-brand-border pb-3">
            <div>
              <span className="text-xs font-bold uppercase tracking-wider text-brand-accent">Sector 3</span>
              <h2 className="text-xl font-bold tracking-tight text-brand-ink mt-0.5">
                Events, Meetups &amp; Check-In Operations
              </h2>
            </div>
            {can(ctx, "events.update") ? (
              <Link
                href="/admin/events"
                className="text-xs font-semibold text-brand-accent hover:underline flex items-center gap-1"
              >
                Manage events &amp; ticketing &rarr;
              </Link>
            ) : null}
          </div>

          {/* Live Published Events Preview Cards */}
          {can(ctx, "events.update") ? (
            <div className="grid gap-4 sm:grid-cols-2">
              {eventList.slice(0, 4).map((ev) => {
                const status = eventStatus(ev);
                return (
                  <div key={ev.id} className="flex flex-col justify-between rounded-3xl border border-brand-border bg-brand-white p-6 shadow-xs">
                    <div className="flex min-w-0 flex-col gap-2">
                      <span className={`w-fit rounded-full px-2.5 py-0.5 text-[11px] font-semibold ring-1 ${status.className}`}>{status.label}</span>
                      <h3 className="mt-1 break-words text-base font-bold text-brand-ink">{ev.title}</h3>
                      <div className="grid gap-1 text-xs text-brand-secondary">
                        <span className="flex items-center gap-1.5"><Clock className="size-3.5 shrink-0 text-brand-accent" aria-hidden /> {ev.startsAt ? `${formatEventDate(ev.startsAt)}, ${formatEventTime(ev.startsAt)}` : "Date not set"}</span>
                        <span className="flex items-center gap-1.5"><MapPin className="size-3.5 shrink-0 text-brand-accent" aria-hidden /> {ev.venue || "Venue not set"}</span>
                        <span className="flex items-center gap-1.5"><Users className="size-3.5 shrink-0 text-brand-accent" aria-hidden /> {ev.confirmed} confirmed{ev.capacity ? ` of ${ev.capacity} places` : ""}</span>
                      </div>
                    </div>

                    <div className="mt-5 flex flex-wrap items-center justify-between gap-2 border-t border-brand-border/60 pt-4 text-xs">
                      <Link href={`/admin/events/${ev.id}/edit`} className="flex items-center gap-1 font-semibold text-brand-accent hover:underline">
                        Edit Event Details &rarr;
                      </Link>
                      {ev.slug && ev.status === "published" ? (
                        <Link href={`/events/${ev.slug}`} target="_blank" className="flex items-center gap-1 text-brand-secondary hover:text-brand-ink">
                          View Public Page <ExternalLink className="size-3" />
                        </Link>
                      ) : null}
                    </div>
                  </div>
                );
              })}
            </div>
          ) : null}

          {/* Sector 3 Authorized Workspace Cards */}
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {allowedModules
              .filter((m) => m.sector === "events")
              .map(({ Icon, ...item }) => (
                <Link
                  key={item.href}
                  href={item.href}
                  className="group flex flex-col justify-between rounded-2xl bg-brand-white p-5 ring-1 border-brand-border ring-brand-border/60 transition hover:-translate-y-0.5 hover:shadow-xs hover:border-brand-ink/30"
                >
                  <div>
                    <span className="flex size-9 items-center justify-center rounded-xl bg-brand-cloud text-brand-ink">
                      <Icon className="size-4" />
                    </span>
                    <h4 className="mt-3 font-bold text-brand-ink text-sm">{item.label}</h4>
                    <p className="mt-1 text-xs leading-relaxed text-brand-secondary">{item.description}</p>
                  </div>
                  <span className="mt-4 inline-flex items-center gap-1 text-xs font-semibold text-brand-accent">
                    Open workspace <ArrowRight className="size-3 transition group-hover:translate-x-1" />
                  </span>
                </Link>
              ))}
          </div>
        </section>
      ) : null}

      {/* ========================================================================= */}
      {/* SECTOR 4: OPERATIONS, PROGRAMS & CONTENT MANAGEMENT                       */}
      {/* ========================================================================= */}
      {hasSector("operations") ? (
        <section className="mt-12 flex flex-col gap-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-brand-border pb-3">
            <div>
              <span className="text-xs font-bold uppercase tracking-wider text-brand-accent">Sector 4</span>
              <h2 className="text-xl font-bold tracking-tight text-brand-ink mt-0.5">
                Operations, Programs &amp; Content Management
              </h2>
            </div>
            {can(ctx, "settings.read") ? (
              <Link
                href="/admin/agreements"
                className="text-xs font-semibold text-brand-accent hover:underline flex items-center gap-1"
              >
                Manage all {totalAgreements} digital agreements &rarr;
              </Link>
            ) : null}
          </div>

          {/* Digital Legal Agreements Preview Table */}
          {can(ctx, "settings.read") ? (
            <div className="rounded-3xl border border-brand-border bg-brand-white p-6 shadow-xs">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-4">
                <div>
                  <h3 className="text-base font-bold text-brand-ink">
                    Digital Agreements
                  </h3>
                  <p className="text-xs text-brand-secondary mt-0.5">
                    The five newest agreements and whether they are signed.
                  </p>
                </div>
                <span className="rounded-full bg-emerald-50 px-3 py-1 text-xs font-bold text-emerald-800">
                  {signedAgreements} of {totalAgreements} signed
                </span>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-brand-border bg-brand-cloud/40 font-semibold text-brand-ink">
                    <tr>
                      <th className="p-3">Agreement</th>
                      <th className="p-3">Signed by</th>
                      <th className="p-3">Organization</th>
                      <th className="p-3">Status</th>
                      <th className="p-3">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-brand-border/60">
                    {agreementList.slice(0, 5).map((agr) => (
                      <tr key={agr.id} className="hover:bg-brand-cloud/20 transition-colors">
                        <td className="p-3 font-bold text-brand-ink">{agr.title}</td>
                        <td className="p-3 text-brand-secondary">{agr.signed_name || agr.recipient_name}</td>
                        <td className="p-3 text-brand-secondary">{agr.signed_org || agr.recipient_org || "Coimbatore Startup Community"}</td>
                        <td className="p-3">
                          <span className={`whitespace-nowrap font-semibold ${agreementStatus[agr.status].className}`}>{agreementStatus[agr.status].label}</span>
                        </td>
                        <td className="p-3">
                          <Link href={`/admin/agreements/${agr.id}`} className="whitespace-nowrap font-semibold text-brand-accent hover:underline text-[11px]">
                            Open &rarr;
                          </Link>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="mt-4 pt-3 border-t border-brand-border/60 flex items-center justify-between text-xs text-brand-muted">
                <span>{totalAgreements - signedAgreements > 0 ? `${totalAgreements - signedAgreements} not signed yet` : "Every agreement is signed"}</span>
                <Link
                  href="/admin/agreements"
                  className="font-semibold text-brand-accent hover:underline flex items-center gap-1"
                >
                  Open Digital Agreements <ArrowRight className="size-3" />
                </Link>
              </div>
            </div>
          ) : null}

          {/* Sector 4 Authorized Workspace Cards */}
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {allowedModules
              .filter((m) => m.sector === "operations")
              .map(({ Icon, ...item }) => (
                <Link
                  key={item.href}
                  href={item.href}
                  className="group flex flex-col justify-between rounded-2xl bg-brand-white p-5 ring-1 border-brand-border ring-brand-border/60 transition hover:-translate-y-0.5 hover:shadow-xs hover:border-brand-ink/30"
                >
                  <div>
                    <span className="flex size-9 items-center justify-center rounded-xl bg-brand-purple/40 text-brand-ink">
                      <Icon className="size-4" />
                    </span>
                    <h4 className="mt-3 font-bold text-brand-ink text-sm">{item.label}</h4>
                    <p className="mt-1 text-xs leading-relaxed text-brand-secondary">{item.description}</p>
                  </div>
                  <span className="mt-4 inline-flex items-center gap-1 text-xs font-semibold text-brand-accent">
                    Open workspace <ArrowRight className="size-3 transition group-hover:translate-x-1" />
                  </span>
                </Link>
              ))}
          </div>
        </section>
      ) : null}

      {/* ========================================================================= */}
      {/* SECTOR 5: PLATFORM, SECURITY & INFRASTRUCTURE GOVERNANCE                  */}
      {/* ========================================================================= */}
      <section className="mt-12 flex flex-col gap-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-brand-border pb-3">
          <div>
            <span className="text-xs font-bold uppercase tracking-wider text-brand-accent">Sector 5</span>
            <h2 className="text-xl font-bold tracking-tight text-brand-ink mt-0.5">
              Platform, Security &amp; Infrastructure Governance
            </h2>
          </div>
        </div>

        {/* Prominent Technology Partner Display & Audit Trail Stream */}
        <div className="grid gap-5 lg:grid-cols-3">
          {/* Partner & Cloud Card */}
          <div className="flex flex-col justify-between rounded-3xl border border-brand-border bg-brand-white p-6 shadow-xs">
            <div>
              <div className="flex items-center gap-2">
                <span className="rounded-full bg-brand-cloud px-3 py-0.5 text-xs font-bold text-brand-accent">
                  Official Technology Partner
                </span>
              </div>
              <h3 className="text-lg font-bold text-brand-ink mt-2">
                Logic Intelligence Technologies
              </h3>
              <p className="mt-1 text-xs leading-relaxed text-brand-secondary">
                Builds and maintains the CSC Circle website, the database, event passes, payments and the WhatsApp agent.
              </p>

              <dl className="mt-4 grid gap-2 border-t border-brand-border/60 pt-3 text-xs">
                <div className="flex flex-wrap justify-between gap-x-3 gap-y-0.5">
                  <dt className="text-brand-muted">Email</dt>
                  <dd className="min-w-0 break-all font-semibold text-brand-ink">{siteConfig.technologyPartner.email}</dd>
                </div>
                {can(ctx, "settings.read") ? (
                  <div className="flex flex-wrap justify-between gap-x-3 gap-y-0.5">
                    <dt className="text-brand-muted">Status of all services</dt>
                    <dd><Link href="/admin/maintenance" className="font-semibold text-brand-accent hover:underline">Maintenance Controls</Link></dd>
                  </div>
                ) : null}
              </dl>
            </div>

            <div className="mt-5 pt-3 border-t border-brand-border/60">
              <a
                href={siteConfig.technologyPartner.url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-brand-accent hover:underline"
              >
                Visit Website <ExternalLink className="size-3" />
              </a>
            </div>
          </div>

          {/* Real-Time Security Audit Stream */}
          {can(ctx, "audit.read") ? (
            <div className="flex flex-col justify-between rounded-3xl border border-brand-border bg-brand-white p-6 shadow-xs lg:col-span-2">
              <div>
                <div className="flex items-center justify-between mb-3">
                  <div className="flex items-center gap-2">
                    <ScrollText className="size-4 text-brand-accent" />
                    <h3 className="text-base font-bold text-brand-ink">
                      Latest Administrator Changes
                    </h3>
                  </div>
                  <span className="text-xs text-brand-muted">{auditCount} entries</span>
                </div>

                <div className="space-y-2">
                  {auditList.map((item) => (
                    <div
                      key={item.id}
                      className="flex items-start justify-between gap-3 rounded-xl bg-brand-cloud/30 p-2.5 text-xs border border-brand-border/40"
                    >
                      <div className="min-w-0 break-words">
                        <span className="font-semibold text-brand-ink">{item.what}{item.about ? `: ${item.about}` : ""}</span>
                        <span className="block text-brand-secondary">{item.who}</span>
                      </div>
                      <span className="shrink-0 text-[11px] text-brand-muted">
                        {formatDateTime(item.at)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              <div className="mt-4 pt-3 border-t border-brand-border/60 flex items-center justify-between text-xs text-brand-muted">
                <span>Every change is kept with the person and the time.</span>
                <Link
                  href="/admin/audit-logs"
                  className="font-semibold text-brand-accent hover:underline flex items-center gap-1"
                >
                  Open the Activity Log <ArrowRight className="size-3" />
                </Link>
              </div>
            </div>
          ) : null}
        </div>

        {/* Sector 5 Authorized Workspace Cards */}
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {allowedModules
            .filter((m) => m.sector === "platform")
            .map(({ Icon, ...item }) => (
              <Link
                key={item.href}
                href={item.href}
                className="group flex flex-col justify-between rounded-2xl bg-brand-white p-5 ring-1 border-brand-border ring-brand-border/60 transition hover:-translate-y-0.5 hover:shadow-xs hover:border-brand-ink/30"
              >
                <div>
                  <span className="flex size-9 items-center justify-center rounded-xl bg-brand-cloud text-brand-ink">
                    <Icon className="size-4" />
                  </span>
                  <h4 className="mt-3 font-bold text-brand-ink text-sm">{item.label}</h4>
                  <p className="mt-1 text-xs leading-relaxed text-brand-secondary">{item.description}</p>
                </div>
                <span className="mt-4 inline-flex items-center gap-1 text-xs font-semibold text-brand-accent">
                  Open workspace <ArrowRight className="size-3 transition group-hover:translate-x-1" />
                </span>
              </Link>
            ))}
        </div>
      </section>
    </>
  );
}
