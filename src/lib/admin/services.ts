import "server-only";
import type { User } from "@supabase/supabase-js";

/**
 * Admin service layer. Every method is permission-checked against the request's
 * AdminContext. preview → DEMO fixtures; live → real Supabase reads; forbidden
 * or closed → an error result. The backend (RLS + privileged ops) is the real
 * authority in Phase 1; this layer never performs privileged writes from the
 * browser and never fabricates an approval.
 */

import {
  type ServiceResult,
  ok,
  fail,
  unavailable,
} from "@/types/member";
import type {
  AdminClaimRow,
  AdminConsultationRow,
  AdminDashboardData,
  AdminEventRow,
  AdminMemberDetails,
  AdminMemberRow,
  AdminPaymentRow,
  AdminReviewRow,
  AdminStartupRow,
  AuditLog,
  ContentBlock,
  MediaAsset,
  NotificationRecord,
} from "@/types/admin";
import type {
  EnrichedAdminPaymentRow,
  EvidenceAuthStatus,
  AttributionStatus,
  PaymentEvidenceSummary,
  PaymentTimelineItem,
} from "@/types/admin-payments";
import { getAdminContext, type AdminContext } from "@/lib/admin/gate";
import type { Permission } from "@/lib/admin/permissions";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { notificationIssueLabel } from "@/lib/admin/status-meta";
import {
  demoAudit,
  demoClaims,
  demoConsultations,
  demoContent,
  demoDashboard,
  demoEvents,
  demoMedia,
  demoMembers,
  demoNotifications,
  demoPayments,
  demoRegistrations,
  demoReviews,
  demoStartups,
} from "@/lib/admin/fixtures";
import type { EventRegistration } from "@/types/member";

type Row = Record<string, unknown>;

async function guard<T>(
  permission: Permission,
  previewData: T,
  liveFn: (ctx: AdminContext) => Promise<ServiceResult<T>>,
): Promise<ServiceResult<T>> {
  const ctx = await getAdminContext();
  if (ctx.mode === "closed") return unavailable("Sign in as an administrator.");
  if (ctx.mode === "forbidden")
    return fail("forbidden", "You don't have administrator access.");
  if (!ctx.permissions.has(permission))
    return fail("forbidden", "You don't have permission for this.");
  if (ctx.mode === "preview") return ok(previewData);
  try {
    return await liveFn(ctx);
  } catch {
    return fail("unknown", "Could not load this data.");
  }
}

export const adminServices = {
  getDashboard(): Promise<ServiceResult<AdminDashboardData>> {
    return guard("members.read", demoDashboard, async (ctx) => {
      const sb = await createClient();
      const head = { count: "exact" as const, head: true };
      const n = (p: { count: number | null }) => p.count ?? 0;

      const [
        accounts,
        active,
        claims,
        events,
        rsvps,
        confirmed,
        consults,
        reviews,
        startups,
      ] = await Promise.all([
        sb.from("profiles").select("*", head),
        sb.from("memberships").select("*", head).eq("status", "active"),
        sb.from("membership_claims").select("*", head).in("status", ["claim_submitted", "pending_verification"]),
        sb.from("events").select("*", head).eq("status", "published"),
        sb.from("rsvp_submissions").select("*", head).eq("status", "pending"),
        sb.from("rsvp_submissions").select("*", head).eq("status", "confirmed"),
        sb.from("consultation_submissions").select("*", head).in("status", ["submitted", "under_review"]),
        sb.from("reviews").select("*", head).eq("moderation", "approved"),
        ctx.permissions.has("directory.manage")
          ? sb.from("directory_startups").select("*", head).eq("status", "pending")
          : Promise.resolve({ count: 0, error: null }),
      ]);

      if ([accounts, active, claims, events, rsvps, confirmed, consults, reviews, startups].some(r => r.error)) return fail("unknown", "Dashboard data could not be loaded.");
      const metrics = [
        { key: "accounts", label: "Website accounts", value: n(accounts), href: "/admin/members" },
        { key: "active", label: "Active memberships", value: n(active), href: "/admin/members" },
        { key: "claims", label: "Pending claims", value: n(claims), href: "/admin/membership-claims" },
        { key: "events", label: "Published events", value: n(events), href: "/admin/events" },
        { key: "rsvps", label: "Pending RSVPs", value: n(rsvps), href: "/admin/registrations" },
        { key: "confirmed", label: "Confirmed registrations", value: n(confirmed), href: "/admin/registrations" },
        { key: "consults", label: "Pending consultations", value: n(consults), href: "/admin/consultations" },
        { key: "payments", label: "Payments to verify", value: 0, href: "/admin/payments" },
        { key: "reviews", label: "Approved reviews", value: n(reviews), href: "/admin/reviews" },
        { key: "attendance", label: "Total check-ins", value: 0, href: "/admin/attendance" },
      ];
      if (ctx.permissions.has("directory.manage")) {
        metrics.splice(3, 0, { key: "startups", label: "Startup submissions to review", value: n(startups), href: "/admin/startups" });
      }

      return ok<AdminDashboardData>({
        metrics,
        pendingStartupCount: ctx.permissions.has("directory.manage") ? n(startups) : undefined,
        recentClaims: [],
        upcomingEvents: [],
        pendingRegistrations: [],
        recentConsultations: [],
        reviewQueue: [],
        recentAudit: [],
        ratingDistribution: demoDashboard.ratingDistribution.map((r) => ({ ...r, count: 0 })),
        registrationsByEvent: [],
      });
    });
  },

  listMembers(): Promise<ServiceResult<AdminMemberRow[]>> {
    return guard("members.read", demoMembers, async () => {
      const admin = createAdminClient();

      // Fetch claims, memberships, profiles, and auth accounts in parallel
      const [claimsRes, membershipsRes, profilesRes] = await Promise.all([
        admin.from("membership_claims").select("*").order("submitted_at", { ascending: false }),
        admin.from("memberships").select("*").order("created_at", { ascending: false }),
        admin.from("profiles").select("id, full_name, display_name, email, whatsapp, designations, startup, created_at, updated_at").order("created_at", { ascending: false }),
      ]);

      const claims = claimsRes.data ?? [];
      const memberships = membershipsRes.data ?? [];
      const profiles = profilesRes.data ?? [];

      const membershipsByUser = new Map<string, Row>();
      for (const m of memberships) {
        if (m.user_id) membershipsByUser.set(String(m.user_id), m as Row);
      }

      const profilesByUser = new Map<string, Row>();
      for (const p of profiles) {
        if (p.id) profilesByUser.set(String(p.id), p as Row);
      }

      const authEmails = new Map<string, string>();
      try {
        const { data: authPage } = await admin.auth.admin.listUsers({ page: 1, perPage: 1000 });
        for (const user of authPage?.users ?? []) {
          if (user.id && user.email) authEmails.set(user.id, user.email);
        }
      } catch {
        // Safe ignore for auth listing
      }

      const membersMap = new Map<string, AdminMemberRow>();

      // 1. Process all membership claims (captures the 71 approved / claimed members)
      for (const c of claims) {
        const r = c as Row;
        const userId = String(r.user_id || r.id);
        const m = membershipsByUser.get(userId);
        const p = profilesByUser.get(userId);

        const desig = (
          r.designation === "other" && typeof r.designation_other === "string"
            ? r.designation_other
            : (r.designation as string) ?? (Array.isArray(p?.designations) ? p.designations[0] : undefined)
        );

        const startupName = (
          (r.startup_affiliation as string) ??
          (typeof p?.startup === "object" && p?.startup ? (p.startup as { name?: string }).name : undefined)
        );

        const status = (
          (m?.status as AdminMemberRow["status"]) ??
          (r.status as AdminMemberRow["status"]) ??
          "active"
        );

        const memberNumber = (
          (m?.member_number as string) ??
          (r.reference as string) ??
          (status === "active" ? `CSC-2026-${String(r.id).slice(0, 6).toUpperCase()}` : undefined)
        );

        membersMap.set(userId, {
          id: userId,
          memberNumber,
          fullName: (r.full_name as string) ?? (p?.full_name as string) ?? (p?.display_name as string) ?? "—",
          email: (r.linked_account_email as string) || (p?.email as string) || authEmails.get(userId) || "—",
          whatsapp: (r.whatsapp as string) ?? (p?.whatsapp as string) ?? undefined,
          designation: desig,
          startup: startupName,
          status,
          joinedAt: (m?.issued_at as string) ?? (r.submitted_at as string) ?? (p?.created_at as string) ?? "",
          updatedAt: (p?.updated_at as string) ?? (m?.updated_at as string) ?? (r.submitted_at as string) ?? "",
        });
      }

      // 2. Process all profiles not already captured by claims
      for (const p of profiles) {
        const r = p as Row;
        const userId = String(r.id);
        if (membersMap.has(userId)) continue;

        const m = membershipsByUser.get(userId);
        const startup = r.startup as { name?: string } | null;
        const desigs = (r.designations as string[]) ?? [];

        membersMap.set(userId, {
          id: userId,
          memberNumber: (m?.member_number as string) ?? undefined,
          fullName: (r.full_name as string) ?? (r.display_name as string) ?? "—",
          email: (r.email as string) || authEmails.get(userId) || "Email unavailable",
          whatsapp: (r.whatsapp as string) ?? undefined,
          designation: desigs[0],
          startup: startup?.name,
          status: ((m?.status as AdminMemberRow["status"]) ?? "not_started"),
          joinedAt: (m?.issued_at as string) ?? (r.created_at as string) ?? "",
          updatedAt: (r.updated_at as string) ?? "",
        });
      }

      // 3. Process any remaining memberships not yet indexed
      for (const m of memberships) {
        const r = m as Row;
        const userId = String(r.user_id);
        if (!userId || membersMap.has(userId)) continue;

        membersMap.set(userId, {
          id: userId,
          memberNumber: (r.member_number as string) ?? undefined,
          fullName: authEmails.get(userId) ? authEmails.get(userId)!.split("@")[0] : "Member",
          email: authEmails.get(userId) || "Email unavailable",
          whatsapp: undefined,
          designation: undefined,
          startup: undefined,
          status: ((r.status as AdminMemberRow["status"]) ?? "not_started"),
          joinedAt: (r.issued_at as string) ?? (r.created_at as string) ?? "",
          updatedAt: (r.updated_at as string) ?? "",
        });
      }

      const rows = Array.from(membersMap.values()).sort((a, b) => {
        const dateA = a.joinedAt || a.updatedAt || "";
        const dateB = b.joinedAt || b.updatedAt || "";
        return dateB.localeCompare(dateA);
      });

      return ok(rows);
    });
  },

  getMember(id: string): Promise<ServiceResult<AdminMemberRow>> {
    return guard<AdminMemberRow>(
      "members.read",
      demoMembers.find((m) => m.id === id) ?? demoMembers[0],
      async () => {
        const list = await this.listMembers();
        if (!list.ok) return list;
        const m = list.data.find((x) => x.id === id);
        return m ? ok(m) : fail("not_found", "Member not found.");
      },
    );
  },

  getMemberDetails(id: string): Promise<ServiceResult<AdminMemberDetails>> {
    return guard<AdminMemberDetails>("members.read", {
      claims: [], startups: [], registrations: [], consultations: [], audit: [],
    }, async (context) => {
      const admin = createAdminClient();
      const sb = await createClient();
      const [claimsResult, startupsResult, registrationsResult, consultationsResult, profileResult] = await Promise.all([
        admin.from("membership_claims").select("id,status,submitted_at,applicant_type,startup_affiliation").or(`user_id.eq.${id},id.eq.${id}`).order("submitted_at", { ascending: false }),
        admin.from("directory_startups").select("id,name,slug,industry,status,updated_at").eq("user_id", id).order("updated_at", { ascending: false }),
        admin.from("event_registrations").select("id,event_id,reference,status,payment,attendance,created_at").eq("user_id", id).order("created_at", { ascending: false }),
        admin.from("consultations").select("id,title,status,scheduled_at,created_at").eq("user_id", id).order("created_at", { ascending: false }),
        admin.from("profiles").select("portrait_path,profile_completion,email").eq("id", id).maybeSingle(),
      ]);

      const registrations = registrationsResult.data ?? [];
      const eventIds = [...new Set(registrations.map((row) => row.event_id))];
      const { data: events } = eventIds.length
        ? await admin.from("events").select("id,title,starts_at").in("id", eventIds)
        : { data: [] };
      const eventById = new Map((events ?? []).map((event) => [event.id, event]));
      const registrationIds = registrations.map((row) => row.id);
      const { data: checkins } = registrationIds.length
        ? await admin.from("attendance_checkins").select("registration_id,checked_in_at").in("registration_id", registrationIds)
        : { data: [] };
      const checkinByRegistration = new Map((checkins ?? []).map((row) => [row.registration_id, row.checked_in_at]));

      const profile = profileResult.data;
      let portraitUrl: string | undefined;
      if (profile?.portrait_path) {
        const { data } = await admin.storage.from("member-portraits").createSignedUrl(profile.portrait_path, 5 * 60);
        portraitUrl = data?.signedUrl;
      }

      const authResult = await admin.auth.admin.getUserById(id);
      const consultations = (consultationsResult.data ?? []).map((row) => ({
        id: row.id, title: row.title, status: row.status,
        scheduledAt: row.scheduled_at ?? undefined, submittedAt: row.created_at,
      }));

      // Legacy website requests are keyed by contact email rather than Auth
      // UUID. Match only this member's stored account email, and only after the
      // role check; never expose the global consultation queue here.
      if (context.permissions.has("consultations.manage") && (profile?.email || authResult.data.user?.email)) {
        const { data: legacyRows, error } = await admin.from("consultation_submissions")
          .select("id,challenge,goal,status,scheduled_at,created_at")
          .eq("email", profile?.email || authResult.data.user!.email!)
          .order("created_at", { ascending: false });
        if (error) return fail("unknown", "Consultation history could not be loaded.");
        for (const row of legacyRows ?? []) consultations.push({
          id: row.id,
          title: row.goal || row.challenge || "Consultation request",
          status: row.status,
          scheduledAt: row.scheduled_at ?? undefined,
          submittedAt: row.created_at,
        });
      }

      let audit: AdminMemberDetails["audit"] = [];
      if (context.permissions.has("audit.read")) {
        const { data: auditRows, error } = await sb.from("audit_logs")
          .select("action,actor_role,target_type,created_at")
          .eq("target_id", id)
          .order("created_at", { ascending: false })
          .limit(50);
        if (error) return fail("unknown", "Member audit history could not be loaded.");
        audit = (auditRows ?? []).map((row) => ({ action: row.action, actorRole: row.actor_role ?? undefined, targetType: row.target_type ?? undefined, createdAt: row.created_at }));
      }

      return ok({
        portraitUrl,
        profileCompletion: profile?.profile_completion ?? undefined,
        lastSignInAt: authResult.data.user?.last_sign_in_at ?? undefined,
        claims: (claimsResult.data ?? []).map((row) => ({ id: row.id, status: row.status, submittedAt: row.submitted_at, applicantType: row.applicant_type, startup: row.startup_affiliation ?? undefined })),
        startups: (startupsResult.data ?? []).map((row) => ({ id: row.id, name: row.name, slug: row.slug, industry: row.industry, status: row.status, updatedAt: row.updated_at })),
        registrations: registrations.map((row) => {
          const event = eventById.get(row.event_id);
          return { id: row.id, eventTitle: event?.title ?? "Event", startsAt: event?.starts_at ?? "", reference: row.reference, status: row.status, payment: row.payment, attendance: row.attendance, checkedInAt: checkinByRegistration.get(row.id) ?? undefined, createdAt: row.created_at };
        }),
        consultations: consultations.sort((a, b) => b.submittedAt.localeCompare(a.submittedAt)),
        audit,
      });
    });
  },

  listClaims(): Promise<ServiceResult<AdminClaimRow[]>> {
    return guard("members.approve", demoClaims, async () => {
      const sb = await createClient();
      const { data } = await sb
        .from("membership_claims")
        .select("*")
        .order("submitted_at", { ascending: false });
      const rows: AdminClaimRow[] = (data ?? []).map((c) => {
        const r = c as Row;
        return {
          id: String(r.id),
          reference: `CLM-${String(r.id).slice(0, 8)}`,
          applicantName: (r.full_name as string) ?? "—",
          email: (r.linked_account_email as string) ?? undefined,
          whatsapp: (r.whatsapp as string) ?? undefined,
          applicantType: (r.applicant_type as AdminClaimRow["applicantType"]) ?? "new_applicant",
          designation: r.designation === "other" && typeof r.designation_other === "string"
            ? r.designation_other
            : (r.designation as string) ?? undefined,
          submittedAt: (r.submitted_at as string) ?? "",
          startup: (r.startup_affiliation as string) ?? undefined,
          declarationAccurate: Boolean(r.declaration_accurate),
          status: (r.status as AdminClaimRow["status"]) ?? "claim_submitted",
        };
      });
      return ok(rows);
    });
  },

  listStartups(): Promise<ServiceResult<AdminStartupRow[]>> {
    return guard("directory.manage", demoStartups, async () => {
      const sb = await createClient();
      const { data, error } = await sb.from("directory_startups").select("*").order("updated_at", { ascending: false });
      if (error) return fail("unknown", "Startup submissions could not be loaded.");
      const adminDb = createAdminClient();
      const ids = (data ?? []).map((row) => row.id);
      const { data: privateRows } = ids.length ? await adminDb.from("directory_startup_private_details").select("startup_id,details").in("startup_id", ids) : { data: [] };
      const privateById = new Map((privateRows ?? []).map((row) => [row.startup_id, row.details as Record<string, unknown>]));
      const rows: AdminStartupRow[] = (data ?? []).map((s) => {
        const r = s as Row;
        const founder = r.founder as { name?: string } | null;
        const details = (r.details && typeof r.details === "object" ? r.details : {}) as Record<string, unknown>;
        return {
          id: String(r.id),
          name: (r.name as string) ?? "—",
          slug: (r.slug as string) ?? "",
          founder: founder?.name ?? "—",
          industry: (r.industry as string) ?? "other",
          description: (r.description as string) ?? "",
          publicationConsent: r.publication_consent === true,
          publicationConsentAt: (r.publication_consent_at as string) ?? undefined,
          website: (r.website as string) ?? undefined,
          collaboration: (r.collaboration as string[]) ?? [],
          status: (r.status as AdminStartupRow["status"]) ?? "draft",
          submittedAt: (r.created_at as string) ?? "",
          updatedAt: (r.updated_at as string) ?? "",
          details,
          privateDetails: privateById.get(String(r.id)) ?? {},
          directoryImagePath: (r.directory_image_path as string) ?? undefined,
          logoPath: (r.logo_url as string) ?? undefined,
          city: typeof details.city === "string" ? details.city : undefined,
        };
      });
      return ok(rows);
    });
  },

  getStartup(id: string): Promise<ServiceResult<AdminStartupRow>> {
    return guard<AdminStartupRow>(
      "directory.manage",
      demoStartups.find((s) => s.id === id) ?? demoStartups[0],
      async () => {
        const list = await this.listStartups();
        if (!list.ok) return list;
        const s = list.data.find((x) => x.id === id);
        return s ? ok(s) : fail("not_found", "Startup not found.");
      },
    );
  },

  listEvents(): Promise<ServiceResult<AdminEventRow[]>> {
    return guard("attendance.scan", demoEvents, async () => {
      const sb = await createClient();
      const context = await getAdminContext();
      let query = sb.from("events").select("*").order("starts_at", { ascending: false });
      if (!context.permissions.has("events.update")) {
        const { data: assignments } = await sb.from("event_staff").select("event_id").eq("user_id", context.userId!);
        query = query.in("id", (assignments ?? []).map(a => a.event_id));
      }
      const { data, error } = await query;
      if (error) return fail("unknown", "Could not load events.");
      const { data: registrations } = context.permissions.has("registrations.read") ? await sb.from("event_registrations").select("event_id, status") : { data: [] };
      const rows: AdminEventRow[] = (data ?? []).map((e) => {
        const r = e as Row;
        return {
          id: String(r.id),
          slug: (r.slug as string) ?? undefined,
          title: (r.title as string) ?? "—",
          category: (r.category as string) ?? "meetup",
          startsAt: (r.starts_at as string) ?? "",
          venue: (r.venue as string) ?? undefined,
          capacity: (r.capacity as number) ?? undefined,
          confirmed: (registrations ?? []).filter(x => x.event_id === r.id && ["confirmed", "checked_in"].includes(x.status)).length,
          waitlisted: (registrations ?? []).filter(x => x.event_id === r.id && x.status === "waitlisted").length,
          status: (r.status as AdminEventRow["status"]) ?? "draft",
          admission: (r.admission as AdminEventRow["admission"]) ?? "free",
          registrationState: (r.registration_state as string) ?? undefined,
          registrationDeadline: (r.registration_deadline as string) ?? undefined,
          registrationDeadlinePassed: Boolean(r.registration_deadline && Date.parse(String(r.registration_deadline)) <= Date.now()),
          isCompleted: Boolean((r.settings as Record<string, unknown> | null)?.completed) || r.registration_state === "completed",
        };
      });
      return ok(rows);
    });
  },

  getEvent(id: string): Promise<ServiceResult<AdminEventRow>> {
    return guard<AdminEventRow>(
      "events.update",
      demoEvents.find((e) => e.id === id) ?? demoEvents[0],
      async () => {
        const list = await this.listEvents();
        if (!list.ok) return list;
        const e = list.data.find((x) => x.id === id);
        return e ? ok(e) : fail("not_found", "Event not found.");
      },
    );
  },

  listRegistrations(): Promise<ServiceResult<EventRegistration[]>> {
    return guard("registrations.read", demoRegistrations, async () => {
      const sb = await createClient();
      const [{ data, error }, { data: profiles }, { data: events }] = await Promise.all([
        sb.from("event_registrations").select("*").order("created_at", { ascending: false }),
        sb.from("profiles").select("id, display_name, full_name"),
        sb.from("events").select("id, title, starts_at, ends_at, venue, location"),
      ]);
      if (error) return fail("unknown", "Could not load registrations.");
      const rows: EventRegistration[] = (data ?? []).map(r => {
        const e = (events ?? []).find(e => e.id === r.event_id);
        const p = (profiles ?? []).find(p => p.id === r.user_id);
        const venue = e?.venue?.trim() ?? "";
        const address = e?.location?.trim() ?? "";
        const location = [venue, address].filter(Boolean).filter((value, index, values) => values.indexOf(value) === index).join(", ");
        return { id: r.id, eventId: r.event_id, eventTitle: e?.title ?? "Event", startsAt: e?.starts_at ?? "", endsAt: e?.ends_at ?? "", location, venue: e?.venue ?? undefined, reference: r.reference || "UID pending", status: r.status, payment: r.payment, attendance: r.attendance, memberName: r.attendee_name?.trim() || p?.full_name?.trim() || p?.display_name?.trim() || "Name unavailable", createdAt: r.created_at };
      });
      return ok(rows);
    });
  },

  listEnquiries(): Promise<ServiceResult<{ id: string; fullName: string; email: string; whatsapp: string; startup: string; event: string; goal: string; status: string; createdAt: string }[]>> {
    return guard("registrations.read", [], async () => {
      const sb = await createClient();
      const { data, error } = await sb.from("rsvp_submissions").select("*").order("created_at", { ascending: false });
      if (error) return fail("unknown", "Could not load RSVP enquiries.");
      return ok((data ?? []).map(r => ({ id: r.id, fullName: r.full_name, email: r.email, whatsapp: r.whatsapp, startup: r.startup ?? "", event: r.event_label ?? "", goal: r.goal ?? "", status: r.status, createdAt: r.created_at })));
    });
  },

  listConsultations(): Promise<ServiceResult<AdminConsultationRow[]>> {
    return guard("consultations.manage", demoConsultations, async () => {
      // Public website consultation enquiries land in consultation_submissions.
      const sb = await createClient();
      const { data } = await sb
        .from("consultation_submissions")
        .select("*")
        .order("created_at", { ascending: false });
      const rows: AdminConsultationRow[] = (data ?? []).map((c) => {
        const r = c as Row;
        return {
          id: String(r.id),
          reference: `CON-${String(r.id).slice(0, 8).toUpperCase()}`,
          fullName: (r.full_name as string) ?? "—",
          startup: (r.startup as string) ?? undefined,
          whatsapp: (r.whatsapp as string) ?? undefined,
          email: (r.email as string) ?? undefined,
          requested: (r.goal as string) ?? (r.challenge as string) ?? "",
          submittedAt: (r.created_at as string) ?? "",
          assignedTo: (r.assigned_rep as string) ?? undefined,
          status: (r.status as AdminConsultationRow["status"]) ?? "submitted",
          scheduledAt: (r.scheduled_at as string) ?? undefined,
        };
      });
      return ok(rows);
    });
  },

  listPayments(): Promise<ServiceResult<EnrichedAdminPaymentRow[]>> {
    const demoEnriched: EnrichedAdminPaymentRow[] = demoPayments.map((p) => ({
      ...p,
      evidenceAuthStatus: "unlinked",
      attributionStatus: "unattributed",
      timeline: [],
    }));

    return guard("payments.verify", demoEnriched, async () => {
      const sb = await createClient();
      const [
        { data: legacy, error: legacyError },
        { data: upiOrders, error: upiError },
        { data: events },
        { data: allEvidence },
        { data: attributions },
        { data: reconciliations },
        { data: auditEvents },
      ] = await Promise.all([
        sb.from("payments").select("*").order("created_at", { ascending: false }),
        sb.from("event_payment_orders").select("*").order("created_at", { ascending: false }).limit(200),
        sb.from("events").select("id, title, settings"),
        sb.from("event_payment_evidence").select("*").order("transaction_time", { ascending: false }).limit(200),
        sb.from("event_payment_attributions").select("*").limit(200),
        sb.from("event_payment_reconciliation").select("*").limit(200),
        sb.from("event_payment_events").select("*").order("created_at", { ascending: true }).limit(500),
      ]);

      if (legacyError && upiError) return fail("unknown", "Could not load payments.");

      const eventMap = new Map((events ?? []).map((e) => [e.id, (e as { title: string }) .title]));
      const eventSettingsMap = new Map((events ?? []).map((e) => [e.id, (e as { settings: unknown }).settings as Record<string, unknown> | null]));
      const isQaEvent = (eventId: string | null | undefined) => {
        if (!eventId) return false;
        const s = eventSettingsMap.get(eventId);
        return Boolean(s?.is_test_event || s?.isTestEvent) || ((events ?? []).find((ev) => (ev as { id: string }).id === eventId) as { slug?: string } | undefined)?.slug === "csc-upi-payment-system-test";
      };
      const evidenceMap = new Map((allEvidence ?? []).map((ev) => [ev.id, ev]));
      const attributionMap = new Map((attributions ?? []).map((a) => [a.order_id, a]));
      const reconciliationMap = new Map((reconciliations ?? []).map((r) => [r.order_id, r]));

      const eventsByOrder = new Map<string, Array<{ id: string; order_id: string | null; event_type: string; details: unknown; created_at: string }>>();
      for (const ev of (auditEvents ?? []) as Array<{ id: string; order_id: string | null; event_type: string; details: unknown; created_at: string }>) {
        if (ev.order_id) {
          const list = eventsByOrder.get(ev.order_id) || [];
          list.push(ev);
          eventsByOrder.set(ev.order_id, list);
        }
      }

      const unmatchedEvidence = (allEvidence ?? []).filter(
        (ev) => ev.reconciliation_state === "unmatched" || ev.reconciliation_state === "ambiguous"
      );

      const legacyRows: EnrichedAdminPaymentRow[] = (legacy ?? []).map((p) => ({
        id: p.id,
        isUpiOrder: false,
        reference: p.reference ?? p.id,
        registrationReference: p.registration_id,
        attendee: "Restricted to registration detail",
        event: "See registration",
        amount: p.amount_minor / 100,
        currency: p.currency,
        method: "Manual Verification",
        status: p.status as AdminPaymentRow["status"],
        verifiedAt: p.reviewed_at ?? undefined,
        verifiedBy: p.reviewed_by ?? undefined,
        evidenceAuthStatus: "unlinked",
        attributionStatus: "unattributed",
        timeline: [],
      }));

      const filteredUpiOrders = (upiOrders ?? []).filter((o) => !isQaEvent((o as { event_id: string | null }).event_id));
      const upiRows: EnrichedAdminPaymentRow[] = filteredUpiOrders.map((o) => {
        const matchedEv = o.matched_evidence_id ? evidenceMap.get(o.matched_evidence_id) : null;
        const attr = attributionMap.get(o.id);
        const recon = reconciliationMap.get(o.id);
        const rawEvents = eventsByOrder.get(o.id) || [];

        let authStatus: EvidenceAuthStatus = "unlinked";
        if (matchedEv) {
          authStatus = matchedEv.auth_status as EvidenceAuthStatus;
        } else if (o.claimed_utr) {
          const candidate = (allEvidence ?? []).find(
            (ev) => ev.utr && o.claimed_utr && ev.utr.trim().toLowerCase() === o.claimed_utr.trim().toLowerCase()
          );
          if (candidate) authStatus = candidate.auth_status as EvidenceAuthStatus;
        }

        let attributionStatus: AttributionStatus = "unattributed";
        if (recon?.matched_by === "admin_manual" || attr?.attribution_method === "admin_bank_record_review") {
          attributionStatus = "manual_attributed";
        } else if (o.status === "reconciled" || recon?.matched_by === "automated_worker" || attr?.eligible_for_settlement) {
          attributionStatus = "attributed";
        }

        const timeline: PaymentTimelineItem[] = [];

        timeline.push({
          id: `created-${o.id}`,
          stage: "order_created",
          title: "Order Initialized",
          description: `Order ${o.order_reference} created for ₹${(o.amount_paise / 100).toFixed(2)} (${o.attendee_count} attendee${o.attendee_count > 1 ? "s" : ""})`,
          timestamp: o.created_at,
          status: "info",
          metadata: { payeeVpa: o.payee_vpa, upiUri: o.upi_uri },
        });

        if (o.claimed_utr) {
          const utrLog = rawEvents.find((e) => e.event_type === "utr_claimed");
          timeline.push({
            id: `utr-${o.id}`,
            stage: "utr_claimed",
            title: "Customer Claimed UTR",
            description: `Claimed UTR reference: ${o.claimed_utr}`,
            timestamp: utrLog?.created_at || o.updated_at,
            status: "pending",
            metadata: (utrLog?.details as Record<string, unknown>) || undefined,
          });
        }

        if (matchedEv) {
          timeline.push({
            id: `ev-${matchedEv.id}`,
            stage: "bank_evidence_received",
            title: "Bank Credit Alert Received",
            description: `${matchedEv.bank} credited ₹${(matchedEv.amount_paise / 100).toFixed(2)} to account XX${matchedEv.receiving_account_suffix} (UTR: ${matchedEv.utr})`,
            timestamp: matchedEv.transaction_time,
            status: "info",
            metadata: { memo: matchedEv.transaction_info_raw, sender: matchedEv.sender_email },
          });

          timeline.push({
            id: `auth-${matchedEv.id}`,
            stage: "auth_evaluated",
            title: `Evidence Authentication: ${matchedEv.auth_status.toUpperCase()}`,
            description:
              matchedEv.auth_status === "authenticated"
                ? "DKIM verified with Axis Bank domain alignment; Apple/iCloud MTA provenance confirmed."
                : matchedEv.auth_status === "needs_review"
                ? "Partial authentication; requires manual admin review of bank record."
                : "Untrusted / forged email headers detected. Automatic and manual settlement blocked.",
            timestamp: matchedEv.created_at,
            status:
              matchedEv.auth_status === "authenticated"
                ? "success"
                : matchedEv.auth_status === "needs_review"
                ? "warning"
                : "error",
            metadata: (matchedEv.auth_details as Record<string, unknown>) || undefined,
          });
        }

        if (attr) {
          timeline.push({
            id: `attr-${attr.id}`,
            stage: "manual_attribution",
            title: attr.attribution_method === "admin_bank_record_review" ? "Manual Review Attribution" : "Bank Reference Attribution",
            description: `Verified by authorized administrator under policy ${attr.policy_version}.`,
            timestamp: attr.verified_at,
            status: attr.eligible_for_settlement ? "success" : "warning",
            metadata: (attr.supporting_evidence as Record<string, unknown>) || undefined,
          });
        }

        if (recon || o.status === "reconciled" || o.status === "verified") {
          const reconLog = rawEvents.find((e) => e.event_type === "payment_reconciled");
          timeline.push({
            id: `recon-${o.id}`,
            stage: "payment_reconciled",
            title: recon?.matched_by === "admin_manual" ? "Manual Admin Fulfillment" : "Automated Reconciliation",
            description: recon?.notes || "Settlement atomic RPC committed: paid registration and passes issued.",
            timestamp: recon?.reconciled_at || o.matched_at || o.updated_at,
            status: "success",
            metadata: (reconLog?.details as Record<string, unknown>) || undefined,
          });
        }

        const candidateEvidences = unmatchedEvidence
          .filter((ev) => ev.amount_paise === o.amount_paise)
          .map((ev) => ({
            id: ev.id,
            bank: ev.bank,
            direction: ev.direction as "CREDIT",
            amountPaise: ev.amount_paise,
            amountRupees: ev.amount_paise / 100,
            utr: ev.utr,
            receivingAccountSuffix: ev.receiving_account_suffix,
            transactionTime: ev.transaction_time,
            transactionInfoRaw: ev.transaction_info_raw,
            senderEmail: ev.sender_email,
            payerName: ev.payer_name || null,
            authStatus: ev.auth_status as EvidenceAuthStatus,
            authDetails: (ev.auth_details as PaymentEvidenceSummary["authDetails"]) || undefined,
            reconciliationState: ev.reconciliation_state as PaymentEvidenceSummary["reconciliationState"],
            matchedOrderId: ev.matched_order_id,
          }));

        let displayStatus: AdminPaymentRow["status"] = "pending_verification";
        if (o.status === "reconciled" || o.status === "verified") displayStatus = "verified";
        else if (o.status === "failed" || o.status === "expired" || o.status === "cancelled") displayStatus = "failed";

        // Platform checkout (Cashfree, or Razorpay for orders from before the switch) orders are settled by a
        // server-verified payment, not by bank alerts, so they get their own method label and timeline.
        const rzp = o as unknown as {
          payment_gateway?: string;
          cashfree_order_id?: string | null;
          cashfree_payment_id?: string | null;
          cashfree_payment_method?: string | null;
          cashfree_captured_at?: string | null;
          razorpay_order_id?: string | null;
          razorpay_payment_id?: string | null;
          razorpay_payment_method?: string | null;
          razorpay_captured_at?: string | null;
        };
        const isPlatformCheckout = rzp.payment_gateway === "cashfree" || rzp.payment_gateway === "razorpay";
        const checkoutOrderId = rzp.cashfree_order_id ?? rzp.razorpay_order_id ?? null;
        const checkoutPaymentId = rzp.cashfree_payment_id ?? rzp.razorpay_payment_id ?? null;
        const checkoutMethod = rzp.cashfree_payment_method ?? rzp.razorpay_payment_method ?? null;
        const checkoutCapturedAt = rzp.cashfree_captured_at ?? rzp.razorpay_captured_at ?? null;
        if (isPlatformCheckout) {
          timeline.length = 0;
          timeline.push({
            id: `created-${o.id}`,
            stage: "order_created",
            title: "Checkout Order Created",
            description: `Order ${o.order_reference} created for ₹${(o.amount_paise / 100).toFixed(2)} (${o.attendee_count} attendee${o.attendee_count > 1 ? "s" : ""}).`,
            timestamp: o.created_at,
            status: "info",
            metadata: { checkoutOrderId },
          });
          if (checkoutCapturedAt || checkoutPaymentId) {
            timeline.push({
              id: `captured-${o.id}`,
              stage: "bank_evidence_received",
              title: "Payment Captured",
              description: `Payment ${checkoutPaymentId ?? ""} captured${checkoutMethod ? ` by ${checkoutMethod.toUpperCase().replace(/_/g, " ")}` : ""} and re-checked with the payment provider for amount and currency.`,
              timestamp: checkoutCapturedAt ?? o.updated_at,
              status: "success",
            });
          }
          if (o.status === "reconciled" || o.status === "verified") {
            timeline.push({
              id: `recon-${o.id}`,
              stage: "payment_reconciled",
              title: "Registration Confirmed",
              description: "Registration confirmed; QR entry pass, receipt and WhatsApp confirmation issued.",
              timestamp: o.matched_at || checkoutCapturedAt || o.updated_at,
              status: "success",
            });
          } else if (displayStatus === "failed") {
            timeline.push({
              id: `failed-${o.id}`,
              stage: "order_created",
              title: o.status === "expired" ? "Order Expired" : "Payment Not Completed",
              description: "No captured payment was recorded for this order.",
              timestamp: o.updated_at,
              status: "warning",
            });
          }
        }

        return {
          id: o.id,
          isUpiOrder: true,
          reference: o.order_reference,
          registrationReference: o.paid_registration_id ? o.paid_registration_id.slice(0, 13) : "Pending match",
          eventId: o.event_id,
          event: eventMap.get(o.event_id) || "CSC Event",
          attendee: o.full_name,
          email: o.email,
          whatsapp: o.whatsapp,
          organization: o.organization,
          attendeeCount: o.attendee_count,
          amount: Number(o.amount_paise) / 100,
          currency: o.currency,
          method: isPlatformCheckout
            ? `Platform Checkout${checkoutMethod ? ` · ${checkoutMethod.toUpperCase().replace(/_/g, " ")}` : ""}`
            : o.claimed_utr ? `UPI (UTR: ${o.claimed_utr})` : "UPI (Axis Bank)",
          gateway: rzp.payment_gateway === "cashfree" ? "cashfree" : rzp.payment_gateway === "razorpay" ? "razorpay" : "upi_direct",
          gatewayPaymentId: isPlatformCheckout ? checkoutPaymentId : null,
          createdAt: o.created_at,
          paidAt: isPlatformCheckout ? checkoutCapturedAt : null,
          status: displayStatus,
          verifiedAt: o.matched_at ?? undefined,
          claimedUtr: o.claimed_utr,
          evidenceId: o.matched_evidence_id,
          evidenceAuthStatus: authStatus,
          attributionStatus,
          matchedAt: o.matched_at,
          matchedBy: (recon?.matched_by as "automated_worker" | "user_utr_claim" | "admin_manual" | null) ?? null,
          notes: recon?.notes,
          evidence: matchedEv ? {
            id: matchedEv.id,
            bank: matchedEv.bank,
            direction: matchedEv.direction as "CREDIT" | "DEBIT",
            amountPaise: matchedEv.amount_paise,
            amountRupees: matchedEv.amount_paise / 100,
            utr: matchedEv.utr,
            receivingAccountSuffix: matchedEv.receiving_account_suffix,
            transactionTime: matchedEv.transaction_time,
            transactionInfoRaw: matchedEv.transaction_info_raw,
            senderEmail: matchedEv.sender_email,
            payerName: matchedEv.payer_name || null,
            authStatus: matchedEv.auth_status as EvidenceAuthStatus,
            authDetails: (matchedEv.auth_details as PaymentEvidenceSummary["authDetails"]) || undefined,
            reconciliationState: matchedEv.reconciliation_state as PaymentEvidenceSummary["reconciliationState"],
            matchedOrderId: matchedEv.matched_order_id,
          } : null,
          timeline,
          candidateEvidences,
        };
      });

      return ok([...upiRows, ...legacyRows]);
    });
  },

  getReconciliationHealth(): Promise<ServiceResult<{
    pendingOrders: number;
    processingOrders: number;
    reconciledOrders: number;
    authenticatedEvidence: number;
    unmatchedEvidence: number;
    ambiguousEvidence: number;
    recentFailures: { id: string; reason: string; at: string }[];
    workerStatus: string;
    lastSyncCompletedAt?: string;
    lastError?: string;
  }>> {
    const empty = {
      pendingOrders: 0,
      processingOrders: 0,
      reconciledOrders: 0,
      authenticatedEvidence: 0,
      unmatchedEvidence: 0,
      ambiguousEvidence: 0,
      recentFailures: [] as { id: string; reason: string; at: string }[],
      workerStatus: "idle",
      lastSyncCompletedAt: undefined as string | undefined,
      lastError: undefined as string | undefined,
    };
    return guard("payments.verify", empty, async () => {
      const sb = await createClient();
      const [pending, processing, reconciled, authEv, unmatchedEv, ambiguousEv, workerRow, failures] = await Promise.all([
        sb.from("event_payment_orders").select("id", { count: "exact", head: true }).eq("status", "pending"),
        sb.from("event_payment_orders").select("id", { count: "exact", head: true }).eq("status", "processing"),
        sb.from("event_payment_orders").select("id", { count: "exact", head: true }).in("status", ["verified", "reconciled"]),
        sb.from("event_payment_evidence").select("id", { count: "exact", head: true }).eq("auth_status", "authenticated"),
        sb.from("event_payment_evidence").select("id", { count: "exact", head: true }).eq("reconciliation_state", "unmatched"),
        sb.from("event_payment_evidence").select("id", { count: "exact", head: true }).eq("reconciliation_state", "ambiguous"),
        sb.from("payment_worker_state").select("last_sync_status,last_sync_completed_at,last_error").eq("id", "primary").maybeSingle(),
        sb.from("payment_worker_messages").select("id,last_error,created_at").not("last_error", "is", null).order("created_at", { ascending: false }).limit(5),
      ]);
      return ok({
        pendingOrders: pending.count ?? 0,
        processingOrders: processing.count ?? 0,
        reconciledOrders: reconciled.count ?? 0,
        authenticatedEvidence: authEv.count ?? 0,
        unmatchedEvidence: unmatchedEv.count ?? 0,
        ambiguousEvidence: ambiguousEv.count ?? 0,
        recentFailures: (failures.data ?? []).map((f) => ({
          id: String((f as { id: unknown }).id),
          reason: String((f as { last_error: unknown }).last_error ?? "unknown"),
          at: String((f as { created_at: unknown }).created_at ?? ""),
        })),
        workerStatus: (workerRow.data as { last_sync_status?: string } | null)?.last_sync_status || "idle",
        lastSyncCompletedAt: (workerRow.data as { last_sync_completed_at?: string } | null)?.last_sync_completed_at ?? undefined,
        lastError: (workerRow.data as { last_error?: string } | null)?.last_error ?? undefined,
      });
    });
  },

  getPaymentWorkerStatus(): Promise<ServiceResult<{
    status: string;
    lastSyncCompletedAt?: string;
    lastSyncMessageCount: number;
    lastSyncMatchedCount: number;
    lastError?: string;
  }>> {
    return guard("payments.verify", { status: "idle", lastSyncCompletedAt: undefined, lastSyncMessageCount: 0, lastSyncMatchedCount: 0, lastError: undefined }, async () => {
      const sb = await createClient();
      const { data } = await sb.from("payment_worker_state").select("*").eq("id", "primary").maybeSingle();
      return ok({
        status: data?.last_sync_status || "idle",
        lastSyncCompletedAt: data?.last_sync_completed_at ?? undefined,
        lastSyncMessageCount: data?.last_sync_message_count ?? 0,
        lastSyncMatchedCount: data?.last_sync_matched_count ?? 0,
        lastError: data?.last_error ?? undefined,
      });
    });
  },

  listReviews(): Promise<ServiceResult<AdminReviewRow[]>> {
    return guard("reviews.moderate", demoReviews, async () => {
      const sb = await createClient();
      const { data: reviews } = await sb
        .from("reviews")
        .select("id, user_id, kind, event_id, collaboration_id, rating, review, moderation, created_at")
        .order("created_at", { ascending: false });

      if (!reviews || reviews.length === 0) return ok([]);

      const userIds = [...new Set(reviews.map((r) => r.user_id).filter(Boolean))];
      const eventIds = [...new Set(reviews.map((r) => r.event_id).filter(Boolean))] as string[];
      const collaborationIds = [...new Set(reviews.map((r) => r.collaboration_id).filter(Boolean))] as string[];

      const [profilesRes, eventsRes, collabsRes] = await Promise.all([
        userIds.length > 0
          ? sb.from("profiles").select("id, full_name, display_name, email").in("id", userIds)
          : Promise.resolve({ data: [] }),
        eventIds.length > 0
          ? sb.from("events").select("id, title").in("id", eventIds)
          : Promise.resolve({ data: [] }),
        collaborationIds.length > 0
          ? sb.from("collaborations").select("id, title").in("id", collaborationIds)
          : Promise.resolve({ data: [] }),
      ]);

      const profileMap = new Map((profilesRes.data ?? []).map((p) => [p.id, p.full_name || p.display_name || p.email || p.id.slice(0, 8)]));
      const eventMap = new Map((eventsRes.data ?? []).map((e) => [e.id, e.title]));
      const collabMap = new Map((collabsRes.data ?? []).map((c) => [c.id, c.title]));

      const rows: AdminReviewRow[] = reviews.map((r) => {
        const kind = (r.kind as "general" | "event" | "collaboration") || "general";
        const kindLabel = kind === "collaboration" ? "Collaboration" : kind === "event" ? "Event" : "Community";
        const targetTitle = kind === "collaboration" && r.collaboration_id
          ? collabMap.get(r.collaboration_id) ?? "Collaboration"
          : kind === "event" && r.event_id
          ? eventMap.get(r.event_id) ?? "Event"
          : "CSC Circle Community";
        const reviewerName = profileMap.get(r.user_id) ?? String(r.user_id).slice(0, 8);

        return {
          id: String(r.id),
          reviewer: reviewerName,
          reviewerName,
          kind,
          kindLabel,
          targetTitle,
          rating: (r.rating as number) ?? 0,
          excerpt: (r.review as string) ?? "",
          submittedAt: (r.created_at as string) ?? "",
          status: (r.moderation as AdminReviewRow["status"]) ?? "submitted",
        };
      });
      return ok(rows);
    });
  },

  listAudit(): Promise<ServiceResult<AuditLog[]>> {
    return guard("audit.read", demoAudit, async () => {
      const sb = await createClient();
      const { data } = await sb.from("audit_logs").select("*").order("created_at", { ascending: false }).limit(100);
      const rows: AuditLog[] = (data ?? []).map((v) => {
        const r = v as Row;
        return {
          id: String(r.id),
          action: (r.action as string) ?? "",
          actorId: String(r.actor_id ?? ""),
          actorRole: (r.actor_role as string) ?? "",
          targetType: (r.target_type as string) ?? "",
          targetId: String(r.target_id ?? ""),
          createdAt: (r.created_at as string) ?? "",
          correlationId: (r.correlation_id as string) ?? undefined,
        };
      });
      return ok(rows);
    });
  },

  listNotifications(): Promise<ServiceResult<NotificationRecord[]>> {
    return guard("roles.manage", demoNotifications, async () => {
      const sb = await createClient(); const { data, error } = await sb.from("notifications").select("*").order("created_at", { ascending: false }).limit(200);
      if (error) return fail("unknown", "Could not load notifications.");
      return ok((data ?? []).map(r => {
        const status = r.status as NotificationRecord["status"];
        const channel = r.channel as NotificationRecord["channel"];
        return { id: r.id, type: r.type, channel, recipient: r.audience === "admin" ? "Configured admin recipients" : channel === "in_app" ? "Authenticated member" : r.recipient ?? "Verified account email", attempts: r.attempts, lastError: notificationIssueLabel(status, r.last_error ?? undefined, channel, r.type), status, createdAt: r.created_at, sentAt: r.sent_at ?? undefined, deliveredAt: r.delivered_at ?? undefined };
      }));
    });
  },

  listMedia(): Promise<ServiceResult<MediaAsset[]>> {
    return guard("media.manage", demoMedia, async () => {
      const sb = await createClient(); const { data, error } = await sb.from("media_assets").select("*").order("created_at", { ascending: false });
      if (error) return fail("unknown", "Could not load media.");
      return ok((data ?? []).map(r => ({ id: r.id, filename: r.filename, altText: r.alt_text ?? undefined, type: r.type ?? "", width: r.width ?? undefined, height: r.height ?? undefined, sizeBytes: r.size_bytes ?? undefined, category: r.category as MediaAsset["category"], visibility: r.visibility as MediaAsset["visibility"], createdAt: r.created_at })));
    });
  },

  listContent(): Promise<ServiceResult<ContentBlock[]>> {
    return guard("content.manage", demoContent, async () => {
      const sb = await createClient(); const { data, error } = await sb.from("content_blocks").select("*").order("key");
      if (error) return fail("unknown", "Could not load content.");
      const now = Date.now();
      return ok((data ?? []).map(r => {
        const status: ContentBlock["status"] = r.deleted_at ? "deleted"
          : r.status === "archived" ? "archived"
          : r.status !== "published" ? (r.status === "draft" ? "draft" : "unpublished")
          : r.visible_from && new Date(r.visible_from).getTime() > now ? "scheduled"
          : r.visible_until && new Date(r.visible_until).getTime() <= now ? "expired"
          : "published";
        return { key: r.key, label: r.label, value: r.value, status, updatedAt: r.updated_at, visibleFrom: r.visible_from ?? undefined, visibleUntil: r.visible_until ?? undefined, deletedAt: r.deleted_at ?? undefined };
      }));
    });
  },
};
