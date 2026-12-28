import type { ElementType } from "react";
import {
  Bell,
  Bot,
  Building2,
  CalendarDays,
  CalendarRange,
  Contact,
  CheckSquare,
  ClipboardList,
  CreditCard,
  FileCheck,
  FileSignature,
  FileText,
  Handshake,
  LayoutDashboard,
  Mail,
  MessagesSquare,
  ScanLine,
  ScrollText,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Star,
  Target,
  UserPlus,
  Users,
  Video,
} from "lucide-react";
import { TEAM_MEETING_ACCESS, type Permission } from "@/lib/admin/permissions";

/** The pages of the admin area with the permission each one needs. The menu and the Settings page both use this list. */
export interface NavItem {
  href: string;
  label: string;
  icon: ElementType;
  perm?: Permission;
  anyPerm?: Permission[];
}

export const navGroups: { heading: string; items: NavItem[] }[] = [
  {
    heading: "Overview",
    items: [{ href: "/admin", label: "Dashboard", icon: LayoutDashboard }],
  },
  {
    heading: "Community",
    items: [
      { href: "/admin/members", label: "Members", icon: Users, perm: "members.read" },
      { href: "/admin/community-data", label: "Community Data", icon: ClipboardList, perm: "members.read" },
      { href: "/admin/membership-claims", label: "Claims", icon: FileCheck, perm: "members.approve" },
      { href: "/admin/startups", label: "Startups", icon: Building2, perm: "directory.manage" },
      { href: "/admin/collaborations", label: "Collaborations", icon: Handshake, perm: "content.manage" },
    ],
  },
  {
    heading: "Events",
    items: [
      { href: "/admin/events", label: "Events", icon: CalendarDays, perm: "events.update" },
      { href: "/admin/event-calendar", label: "Event Calendar", icon: CalendarRange, anyPerm: TEAM_MEETING_ACCESS },
      { href: "/admin/registrations", label: "Registrations", icon: ClipboardList, perm: "registrations.read" },
      { href: "/admin/check-in", label: "Check-in", icon: ScanLine, perm: "attendance.scan" },
      { href: "/admin/attendance", label: "Attendance", icon: CheckSquare, perm: "registrations.read" },
    ],
  },
  {
    heading: "Operations",
    items: [
      { href: "/admin/team-meetings", label: "Team Meetings", icon: Video, anyPerm: TEAM_MEETING_ACCESS },
      { href: "/admin/partners", label: "Partner Contacts", icon: Contact, anyPerm: TEAM_MEETING_ACCESS },
      { href: "/admin/messages", label: "Contact Messages", icon: MessagesSquare, perm: "consultations.manage" },
      { href: "/admin/payments", label: "Payments", icon: CreditCard, perm: "payments.verify" },
      { href: "/admin/reviews", label: "Reviews", icon: Star, perm: "reviews.moderate" },
      { href: "/admin/whatsapp-agent", label: "WhatsApp Agent", icon: Bot, perm: "members.read" },
    ],
  },
  {
    heading: "Platform",
    items: [
      { href: "/admin/website-texts", label: "Website Texts", icon: FileText, perm: "content.manage" },
      { href: "/admin/opportunities", label: "Opportunities", icon: Target, perm: "content.manage" },
      { href: "/admin/notifications", label: "Notifications", icon: Bell, anyPerm: ["notifications.manage", "events.publish"] },
      { href: "/admin/agreements", label: "Digital Agreements", icon: FileSignature, perm: "settings.read" },
      { href: "/admin/studio", label: "Email & PDF Studio", icon: Mail, anyPerm: ["settings.read", "payments.verify"] },
      { href: "/admin/maintenance", label: "Maintenance Controls", icon: ShieldAlert, perm: "settings.read" },
      { href: "/admin/audit-logs", label: "Activity Log", icon: ScrollText, perm: "audit.read" },
      { href: "/admin/settings", label: "Settings", icon: Settings, perm: "settings.read" },
      { href: "/admin/invitations", label: "Administrator Invitations", icon: UserPlus, perm: "roles.manage" },
      { href: "/admin/roles", label: "Roles & Permissions", icon: ShieldCheck, perm: "roles.manage" },
    ],
  },
];

/** Whether someone with these permissions may open a page. */
export function mayOpen(item: Pick<NavItem, "perm" | "anyPerm">, has: (permission: Permission) => boolean): boolean {
  return (!item.perm || has(item.perm)) && (!item.anyPerm || item.anyPerm.some(has));
}
