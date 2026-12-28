/**
 * What administrators may do.
 *
 * One person has full access: the Super Admin. Team members get the role "Admin", which covers the daily work and lets
 * them see everything, except for the reserved permissions below. The narrower roles are for people who help with one
 * area only, for example at the check-in desk.
 *
 * The browser uses this list to show or lock buttons. The real checks are on the server and in the database function
 * private.has_permission, which has the same lists (supabase/migrations/20261224200000_admin_role.sql).
 */

export type AdminRole =
  | "super_admin"
  | "admin"
  | "community_admin"
  | "event_manager"
  | "checkin_staff"
  | "finance_reviewer"
  | "content_manager"
  | "tech_admin";

export type Permission =
  | "members.read"
  | "members.approve"
  | "members.suspend"
  | "directory.manage"
  | "events.create"
  | "events.update"
  | "events.publish"
  | "registrations.read"
  | "registrations.approve"
  | "attendance.scan"
  | "consultations.manage"
  | "payments.verify"
  | "reviews.moderate"
  | "content.manage"
  | "media.manage"
  | "notifications.manage"
  | "audit.read"
  | "settings.read"
  | ReservedPermission;

/** Only the Super Admin has these. */
export type ReservedPermission =
  | "data.export"
  | "agreements.manage"
  | "finance.close"
  | "records.delete"
  | "settings.manage"
  | "meetings.manage"
  | "roles.manage";

export const RESERVED_PERMISSIONS: ReservedPermission[] = [
  "data.export",
  "agreements.manage",
  "finance.close",
  "records.delete",
  "settings.manage",
  "meetings.manage",
  "roles.manage",
];

const DAILY_WORK: Permission[] = [
  "members.read",
  "members.approve",
  "members.suspend",
  "directory.manage",
  "events.create",
  "events.update",
  "events.publish",
  "registrations.read",
  "registrations.approve",
  "attendance.scan",
  "consultations.manage",
  "payments.verify",
  "reviews.moderate",
  "content.manage",
  "media.manage",
  "notifications.manage",
  "audit.read",
  "settings.read",
];

export const ALL_PERMISSIONS: Permission[] = [...DAILY_WORK, ...RESERVED_PERMISSIONS];

export const rolePermissions: Record<AdminRole, Permission[]> = {
  super_admin: ALL_PERMISSIONS,
  admin: DAILY_WORK,
  community_admin: [
    "members.read",
    "members.approve",
    "members.suspend",
    "directory.manage",
    "consultations.manage",
    "reviews.moderate",
    "registrations.read",
  ],
  event_manager: [
    "events.create",
    "events.update",
    "events.publish",
    "registrations.read",
    "registrations.approve",
    "attendance.scan",
  ],
  checkin_staff: ["attendance.scan"],
  finance_reviewer: ["payments.verify", "registrations.read"],
  content_manager: ["content.manage", "media.manage", "reviews.moderate"],
  tech_admin: ["audit.read", "settings.read"],
};

export const roleLabels: Record<AdminRole, string> = {
  super_admin: "Super Admin",
  admin: "Admin",
  community_admin: "Community Admin",
  event_manager: "Event Manager",
  checkin_staff: "Check-In Staff",
  finance_reviewer: "Finance Reviewer",
  content_manager: "Content Manager",
  tech_admin: "Technical Administrator",
};

export const roleDescriptions: Record<AdminRole, string> = {
  super_admin: "Full access to everything, including downloads, agreements, settings and administrator access.",
  admin: "For team members. Sees everything and does the daily work, without the actions reserved for the Super Admin.",
  community_admin: "Members, startups, contact messages and reviews.",
  event_manager: "Events, registrations and check-in.",
  checkin_staff: "Scans event passes at the door.",
  finance_reviewer: "Payments and registrations.",
  content_manager: "Collaborations, opportunities, website texts and reviews.",
  tech_admin: "Views the settings, the maintenance page and the activity log.",
};

/** The roles that can be given to someone. Full access stays with one account, so it is not one of them. */
export const ASSIGNABLE_ROLES = ["admin", "community_admin", "event_manager", "checkin_staff", "finance_reviewer", "content_manager", "tech_admin"] as const satisfies readonly AdminRole[];

export const permissionLabels: Record<Permission, string> = {
  "members.read": "View members and survey answers",
  "members.approve": "Approve memberships",
  "members.suspend": "Suspend members",
  "directory.manage": "Manage the startup directory",
  "events.create": "Create events",
  "events.update": "Edit events",
  "events.publish": "Publish and cancel events",
  "registrations.read": "View registrations",
  "registrations.approve": "Approve registrations and resend passes",
  "attendance.scan": "Scan passes and check attendees in",
  "consultations.manage": "Answer contact messages",
  "payments.verify": "View payments and add event expenses",
  "reviews.moderate": "Moderate reviews",
  "content.manage": "Manage collaborations, opportunities and website texts",
  "media.manage": "Upload pictures and files",
  "notifications.manage": "View and resend notifications",
  "audit.read": "View the activity log",
  "settings.read": "View settings, maintenance and agreements",
  "data.export": "Download reports, PDFs and member data",
  "agreements.manage": "Create, send and withdraw agreements",
  "finance.close": "Close event finances and change report details",
  "records.delete": "Delete records permanently",
  "settings.manage": "Switch settings and maintenance on or off",
  "meetings.manage": "Plan team meetings and send the invitations",
  "roles.manage": "Give, change and remove administrator access",
};

/** Everybody who looks after an area takes part in team meetings and sees the plan of the year and the partners. Volunteers who only scan passes at the door do not. */
export const TEAM_MEETING_ACCESS: Permission[] = ["members.read", "events.update", "payments.verify", "content.manage", "settings.read"];

/** The person with full access, as named to other administrators. */
export const SUPER_ADMIN = { name: "Vikash Saravanan", title: "Chief Technology Officer and Technology Partner" };

/** Shown when another administrator tries something reserved. */
export const RESERVED_MESSAGE = `Only ${SUPER_ADMIN.name}, ${SUPER_ADMIN.title}, can do this.`;

export function roleHasPermission(
  role: AdminRole,
  permission: Permission,
): boolean {
  return rolePermissions[role]?.includes(permission) ?? false;
}

export function permissionsFor(roles: AdminRole[]): Set<Permission> {
  const set = new Set<Permission>();
  for (const role of roles) {
    for (const p of rolePermissions[role] ?? []) set.add(p);
  }
  return set;
}
