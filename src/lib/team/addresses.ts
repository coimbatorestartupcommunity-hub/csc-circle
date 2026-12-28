import type { AdminRole } from "@/lib/admin/permissions";
import { siteConfig } from "@/lib/content/site";

/**
 * The addresses of the core team, exactly as the contact page shows them. Team meetings are sent to them, and the
 * Roles & Permissions page has an invitation ready for each one.
 */
type DeskTitle = (typeof siteConfig.leadershipDesks)[number]["title"];

/** The role that fits the work of each desk. Everything reserved stays with the Super Admin. */
const DESK_ROLES: Record<DeskTitle, Exclude<AdminRole, "super_admin">> = {
  "Office of the President & Founder": "admin",
  "Vice President & Strategic Partnerships": "admin",
  "Executive Office & CEO": "admin",
  "Technology & Platform Architecture Desk": "tech_admin",
  "Community Engagement & Member Welfare Desk": "community_admin",
  "Operations & Event Logistics Desk": "event_manager",
  "Brand Strategy, Media & Press Desk": "content_manager",
};

export interface TeamAddress {
  email: string;
  name: string;
  position: string;
  role: Exclude<AdminRole, "super_admin">;
}

export const TEAM_ADDRESSES: TeamAddress[] = siteConfig.leadershipDesks.flatMap((desk) =>
  [desk.email, desk.altEmail]
    .filter((email): email is NonNullable<typeof email> => Boolean(email))
    .map((email) => ({ email: email.toLowerCase(), name: desk.leader, position: desk.role, role: DESK_ROLES[desk.title] })));

export const teamAddress = (email: string): TeamAddress | undefined => TEAM_ADDRESSES.find((person) => person.email === email);
