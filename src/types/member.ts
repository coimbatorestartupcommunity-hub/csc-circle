/**
 * Member-portal domain types (Phase 3).
 *
 * These are backend-agnostic contracts. Phase 1 implements them against
 * Supabase (Auth + RLS). Statuses are typed unions with documented legal
 * transitions — never raw strings sprinkled through the UI.
 *
 * SECURITY: nothing here, and nothing built on it, treats a client-held value
 * (email, member id, localStorage, URL param) as proof of authentication. The
 * production member area is gated server-side (see lib/services/member/gate).
 */

/* -------------------------------------------------------------------------- */
/*  Auth                                                                      */
/* -------------------------------------------------------------------------- */

export interface AuthenticatedUser {
  id: string;
  email: string;
  displayName?: string;
  avatarUrl?: string;
  portraitUrl?: string;
  portraitPath?: string;
  portraitPublic?: boolean;
  emailVerified: boolean;
  provider: "google" | "email";
}

export interface AuthSession {
  user: AuthenticatedUser;
  expiresAt: string;
}

/* -------------------------------------------------------------------------- */
/*  Membership                                                                */
/* -------------------------------------------------------------------------- */

export type MembershipStatus =
  | "not_started"
  | "profile_incomplete"
  | "claim_submitted"
  | "pending_verification"
  | "approved"
  | "active"
  | "rejected"
  | "suspended"
  | "revoked"
  | "expired";

/** Legal forward transitions for a membership. The server is the authority. */
export const membershipTransitions: Record<MembershipStatus, MembershipStatus[]> = {
  not_started: ["profile_incomplete", "claim_submitted"],
  profile_incomplete: ["claim_submitted"],
  claim_submitted: ["pending_verification", "rejected"],
  pending_verification: ["approved", "rejected"],
  approved: ["active"],
  active: ["suspended", "revoked", "expired"],
  rejected: ["claim_submitted"],
  suspended: ["active", "revoked"],
  revoked: [],
  expired: ["active"],
};

export function canTransitionMembership(
  from: MembershipStatus,
  to: MembershipStatus,
): boolean {
  return membershipTransitions[from]?.includes(to) ?? false;
}

export interface Membership {
  id: string;
  status: MembershipStatus;
  /** Official member number, e.g. CSC-2026-000001 — issued by the backend only. */
  memberNumber?: string;
  issuedAt?: string;
  expiresAt?: string;
}

export type MemberDesignation =
  | "startup_founder"
  | "founder"
  | "co_founder"
  | "aspiring_entrepreneur"
  | "early_entrepreneur"
  | "entrepreneur"
  | "business_person"
  | "investor"
  | "innovator"
  | "mentor"
  | "team_member"
  | "developer"
  | "student_entrepreneur"
  | "designer"
  | "marketing"
  | "other";

/* -------------------------------------------------------------------------- */
/*  Member profile                                                            */
/* -------------------------------------------------------------------------- */

export type CommunityGoal =
  | "networking"
  | "technical_collaboration"
  | "finding_co_founder"
  | "mentorship"
  | "product_development"
  | "marketing"
  | "funding_connections"
  | "hiring"
  | "startup_learning"
  | "community_participation";

export interface MemberProfile {
  id: string;
  fullName: string;
  displayName: string;
  email: string;
  whatsapp?: string;
  city?: string;
  designationOther?: string;
  avatarUrl?: string;
  /** Private, server-validated 4:5 portrait used by the profile and eligible ID card. */
  portraitPath?: string;
  portraitUrl?: string;
  /** Private 4:3 crop used only when directory name/photo publication is consented. */
  directoryPhotoPath?: string;
  directoryPhotoUrl?: string;
  portraitPublic?: boolean;
  designations: MemberDesignation[];
  startup?: {
    name?: string;
    website?: string;
    industry?: string;
    stage?: string;
    role?: string;
    description?: string;
    logoUrl?: string;
    challenges?: string;
  };
  goals: CommunityGoal[];
  skills?: string[];
  aboutMe?: string;
  /** Consent flags, each independently recorded by the backend. */
  consent: {
    membershipTerms: boolean;
    operationalEmail: boolean;
    marketingEmail: boolean;
    directoryParticipation: boolean;
    displayNamePublicly: boolean;
    displayPhotoPublicly: boolean;
    communityProfileVisible?: boolean;
    showProfilePhotoToMembers?: boolean;
    showCityToMembers?: boolean;
    showProfessionalRoleToMembers?: boolean;
    showAboutMeToMembers?: boolean;
    showSkillsToMembers?: boolean;
    showStartupAffiliationsToMembers?: boolean;
    shareWhatsappWithMembers?: boolean;
  };
  membership: Membership;
  profileCompletion: number; // 0–100
}

/** The data shown on the virtual membership ID card. */
export interface MemberCard {
  memberNumber: string;
  fullName: string;
  designationLabel: string;
  startupName?: string;
  avatarUrl?: string;
  status: MembershipStatus;
  issuedAt?: string;
  expiresAt?: string;
  /** Opaque verification token — resolved server-side. Never raw PII. */
  verificationToken: string;
}

/* -------------------------------------------------------------------------- */
/*  Events: registrations & passes                                            */
/* -------------------------------------------------------------------------- */

export type RegistrationStatus =
  | "draft"
  | "pending"
  | "pending_review"
  | "pending_payment"
  | "payment_verification"
  | "confirmed"
  | "waitlisted"
  | "cancelled"
  | "refunded"
  | "checked_in";

export type AttendanceStatus = "not_attended" | "checked_in" | "no_show";
export type PaymentStatus = "not_required" | "pending" | "paid" | "refunded";

export interface EventRegistration {
  id: string;
  eventId: string;
  eventTitle: string;
  eventCoverImage?: string;
  startsAt: string;
  endsAt: string;
  venue?: string;
  location: string;
  reference: string;
  status: RegistrationStatus;
  payment: PaymentStatus;
  attendance: AttendanceStatus;
  memberName: string;
  createdAt: string;
}

/** Only a confirmed/checked-in registration is eligible for a valid pass. */
export const passEligibleStatuses: RegistrationStatus[] = ["confirmed", "checked_in"];

export function isPassEligible(status: RegistrationStatus): boolean {
  return passEligibleStatuses.includes(status);
}

export interface EventPass {
  registrationId: string;
  eventTitle: string;
  startsAt: string;
  endsAt: string;
  venue?: string;
  location: string;
  memberName: string;
  /** Same private profile portrait shown on the member's digital ID, when available. */
  avatarUrl?: string;
  /** Contact details from this attendee's own registration record. */
  email?: string;
  phone?: string;
  reference: string;
  status: RegistrationStatus;
  /** Opaque, event-scoped verification token — resolved server-side. */
  verificationToken: string;
  /** Online or hybrid event: the attendee joins through the Google Meet check-in. */
  hasOnlineCheckIn: boolean;
  /** There is no venue: the pass is used for the online check-in only. */
  onlineOnly?: boolean;
}

/* -------------------------------------------------------------------------- */
/*  Consultations                                                             */
/* -------------------------------------------------------------------------- */

export type ConsultationStatus =
  | "submitted"
  | "under_review"
  | "more_info_required"
  | "approved"
  | "scheduled"
  | "completed"
  | "declined"
  | "cancelled";

export interface ConsultationRequest {
  id: string;
  title: string;
  submittedAt: string;
  goal: string;
  assignedRep?: string;
  status: ConsultationStatus;
  scheduledAt?: string;
  mode?: "online" | "in_person";
  memberNotes?: string;
}

/* -------------------------------------------------------------------------- */
/*  Reviews                                                                   */
/* -------------------------------------------------------------------------- */

export type ReviewModerationStatus =
  | "draft"
  | "submitted"
  | "under_review"
  | "approved"
  | "rejected";

export interface CommunityReview {
  id: string;
  rating: number;
  review: string;
  createdAt: string;
  updatedAt?: string;
  moderation: ReviewModerationStatus;
  /** General community review vs. event-specific (future). */
  kind: "general" | "event" | "collaboration";
  collaborationId?: string;
  collaborationTitle?: string;
  eventId?: string;
  eventTitle?: string;
}

/* -------------------------------------------------------------------------- */
/*  Service result envelope                                                   */
/* -------------------------------------------------------------------------- */

export type ServiceResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: ServiceError };

export interface ServiceError {
  code: ServiceErrorCode;
  message: string;
}

export type ServiceErrorCode =
  | "unavailable" // backend not yet connected (Phase 1)
  | "unauthenticated"
  | "forbidden"
  | "not_found"
  | "validation"
  | "conflict"
  | "rate_limited"
  | "unknown";

export function ok<T>(data: T): ServiceResult<T> {
  return { ok: true, data };
}

export function fail(code: ServiceErrorCode, message: string): ServiceResult<never> {
  return { ok: false, error: { code, message } };
}

/**
 * What a page needs from an answer: the data, or null when there is none. When the data exists but could not be read, this
 * throws and the visitor sees "please try again" instead of a page that says there is nothing.
 */
export function dataOrNull<T>(result: ServiceResult<T>): T | null {
  if (result.ok) return result.data;
  if (result.error.code === "unknown") throw new Error(result.error.message);
  return null;
}

/** Standard "backend not connected yet" result used before Phase 1. */
export function unavailable(
  message = "This feature activates when secure backend services are connected (Phase 1).",
): ServiceResult<never> {
  return fail("unavailable", message);
}
