import "server-only";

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
  AdminEventRow,
  AdminMemberDetails,
  AdminMemberRow,
  AdminReviewRow,
  AdminStartupRow,
  ContentBlock,
  NotificationRecord,
} from "@/types/admin";
import type { AdminPayment } from "@/types/admin-payments";
import { toAdminPayment } from "@/lib/admin/payments";
import { getAdminContext, type AdminContext } from "@/lib/admin/gate";
import type { Permission } from "@/lib/admin/permissions";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { notificationIssueLabel } from "@/lib/admin/status-meta";
import {
  demoClaims,
  demoConsultations,
  demoContent,
  demoEvents,
  demoMembers,
  demoNotifications,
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
  listMembers(): Promise<ServiceResult<AdminMemberRow[]>> {
    return guard("members.read", demoMembers, async () => {
      const admin = createAdminClient();

      // Fetch claims, memberships, profiles, and auth accounts in parallel
      const [claimsRes, membershipsRes, profilesRes] = await Promise.all([
        admin.from("membership_claims").select("*").order("submitted_at", { ascending: false }),
        admin.from("memberships").select("*").order("created_at", { ascending: false }),
        admin.from("profiles").select("id, full_name, display_name, email, whatsapp, designations, startup, created_at, updated_at").order("created_at", { ascending: false }),
      ]);

      // Half a list would look like a complete one, so any missing part is an error.
      const failed = claimsRes.error ?? membershipsRes.error ?? profilesRes.error;
      if (failed) {
        console.error("[admin] members could not be loaded:", failed.message);
        return fail("unknown", "Could not load the members. Please try again.");
      }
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

        // Only a number that was really issued. What an applicant typed is shown with the claim.
        const memberNumber = (m?.member_number as string) ?? undefined;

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

  /** The newest ticket orders. Every one of them goes through the Cashfree checkout. */
  listPayments(): Promise<ServiceResult<AdminPayment[]>> {
    return guard("payments.verify", [], async () => {
      const sb = await createClient();
      const [orders, events, notes] = await Promise.all([
        sb.from("event_payment_orders").select("*").order("created_at", { ascending: false }).limit(1000),
        sb.from("events").select("id,title"),
        sb.from("event_payment_events").select("order_id,event_type,details,created_at").in("event_type", ["ticket_not_issued", "payment_refunded"]).order("created_at", { ascending: true }),
      ]);
      if (orders.error || events.error || notes.error) return fail("unknown", "Could not load payments.");
      const titles = new Map(events.data.map((event) => [event.id, event.title]));
      return ok(orders.data.map((order) => toAdminPayment(order, titles.get(order.event_id) ?? "Event", notes.data.filter((note) => note.order_id === order.id))));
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

  listNotifications(): Promise<ServiceResult<NotificationRecord[]>> {
    return guard("notifications.manage", demoNotifications, async () => {
      const sb = await createClient(); const { data, error } = await sb.from("notifications").select("*").order("created_at", { ascending: false }).limit(200);
      if (error) return fail("unknown", "Could not load notifications.");
      return ok((data ?? []).map(r => {
        const status = r.status as NotificationRecord["status"];
        const channel = r.channel as NotificationRecord["channel"];
        return { id: r.id, type: r.type, channel, recipient: r.audience === "admin" ? "Configured admin recipients" : channel === "in_app" ? "Authenticated member" : r.recipient ?? "Verified account email", attempts: r.attempts, lastError: notificationIssueLabel(status, r.last_error ?? undefined, channel, r.type), status, createdAt: r.created_at, sentAt: r.sent_at ?? undefined, deliveredAt: r.delivered_at ?? undefined };
      }));
    });
  },

  listContent(): Promise<ServiceResult<ContentBlock[]>> {
    return guard("content.manage", demoContent, async () => {
      const sb = await createClient(); const { data, error } = await sb.from("content_blocks").select("*").not("key", "like", "system.%").order("key");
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
