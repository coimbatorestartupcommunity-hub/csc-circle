import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import { roleLabels, permissionLabels, type AdminRole, type Permission } from "@/lib/admin/permissions";
import { formatRupees } from "@/lib/finance/event-finance";
import { tidyName } from "@/lib/finance/attendees";
import { createAdminClient } from "@/lib/supabase/admin";

/** The activity log: every entry says in plain words who did what, and to which record. */

export const ACTIVITY_GROUPS = [
  { id: "all", label: "Everything", patterns: [] },
  { id: "downloads", label: "Downloads", patterns: ["export.%"] },
  { id: "access", label: "Access", patterns: ["admin.role.%", "admin.invitation.%", "access.%"] },
  { id: "settings", label: "Settings", patterns: ["settings.%"] },
  { id: "agreements", label: "Agreements", patterns: ["agreement.%"] },
  { id: "money", label: "Payments", patterns: ["payment.%", "event.finance.%", "event.payments.%", "event.expense.%"] },
  { id: "events", label: "Events", patterns: ["event.%", "event_plan.%", "event_notice.%", "attendance.%", "registration.%", "proposal.%"], without: ["event.finance.%", "event.payments.%", "event.expense.%"] },
  { id: "partners", label: "Partners", patterns: ["partner.%"] },
  { id: "members", label: "Members", patterns: ["claim.%", "member.%", "startup.%", "directory.%", "review.%", "profile_sharing.%"] },
  { id: "website", label: "Website", patterns: ["community_update.%", "content.%", "collaboration.%", "resource.%", "opportunity.%", "admin.%.permanently_deleted"] },
  { id: "messages", label: "Messages", patterns: ["notification.%", "contact_message.%", "support_request.%", "whatsapp_history.%", "team.meeting.%"] },
] as const satisfies readonly { id: string; label: string; patterns: readonly string[]; without?: readonly string[] }[];

export type ActivityGroup = (typeof ACTIVITY_GROUPS)[number]["id"];

const SENTENCES: Record<string, string> = {
  "export.community_data": "Downloaded the community data",
  "export.members": "Downloaded the member list",
  "export.event_registrations": "Downloaded the registrations of an event",
  "export.attendance": "Downloaded the attendance list",
  "export.financial_report": "Downloaded the financial report",
  "export.financial_report_with_receipts": "Downloaded the report with receipts",
  "export.receipt": "Downloaded a payment receipt",
  "export.agreement": "Downloaded an agreement",
  "export.event_plan": "Downloaded the event calendar",
  "export.partner_contacts": "Downloaded the partner contacts",
  "export.maintenance_history": "Downloaded the maintenance history",
  "access.refused": "Tried something reserved for the Super Admin",
  "admin.role.assigned": "Received administrator access",
  "admin.role.changed": "Changed an administrator's role",
  "admin.role.revoked": "Removed administrator access",
  "admin.invitation.created": "Invited an administrator",
  "admin.invitation.accepted": "Accepted an administrator invitation",
  "admin.invitation.resent": "Sent an administrator invitation again",
  "admin.invitation.revoked": "Withdrew an administrator invitation",
  "admin.invitation.expired": "An administrator invitation expired",
  "admin.invitation.delivery_failed": "An administrator invitation could not be delivered",
  "settings.changed": "Changed a setting",
  "agreement.created": "Created an agreement",
  "team.group_link.saved": "Saved the link of the team's WhatsApp group",
  "team.group_link.removed": "Removed the link of the team's WhatsApp group",
  "team.meeting.planned": "Planned a team meeting",
  "team.meeting.sent": "Sent the invitation of a team meeting",
  "team.meeting.updated": "Changed a team meeting and told everybody",
  "team.meeting.reminded": "Sent a reminder of a team meeting",
  "team.meeting.cancelled": "Cancelled a team meeting",
  "team.meeting.resent": "Sent emails of a team meeting again",
  "team.meeting.notes_sent": "Sent the notes of a team meeting",
  "team.meeting.deleted": "Deleted the draft of a team meeting",
  "event_plan.added": "Added an event to the calendar of the year",
  "event_plan.changed": "Changed an event in the calendar of the year",
  "event_plan.confirmed": "Confirmed an event in the calendar of the year",
  "event_plan.deleted": "Deleted an event from the calendar of the year",
  "partner.added": "Added a partner contact",
  "partner.changed": "Changed a partner contact",
  "partner.deleted": "Deleted a partner contact",
  "directory.asked": "Asked people of the survey whether their startup may be shown",
  "directory.person_approve": "Approved a person for the Founder Directory",
  "directory.person_hide": "Hid a person in the Founder Directory",
  "directory.person_show": "Showed a person in the Founder Directory again",
  "agreement.sent": "Sent an agreement for signing",
  "agreement.withdrawn": "Withdrew an agreement",
  "agreement.copy_emailed": "Emailed a signed agreement to its signer",
  "agreement.deleted": "Deleted an unsigned agreement",
  "agreement.amended": "Amended a signed agreement",
  "agreement.updated": "Corrected an agreement that is not signed yet",
  "payment.deleted": "Deleted a payment record",
  "payment.rechecked": "Checked a payment with Cashfree",
  "event.payments.closed": "Closed the finances of an event",
  "event.payments.reopened": "Reopened the finances of an event",
  "event.finance.settings_updated": "Changed the report details of an event",
  "event.finance.organizers_updated": "Changed the organisations of an event",
  "event.finance.ledger_corrected": "Corrected the finances of an event",
  "event.expense.added": "Added an event expense",
  "event.expense.deleted": "Deleted an event expense",
  "event.expense.receipt_attached": "Attached a receipt to an expense",
  "event.published": "Published an event",
  "event.draft": "Saved an event as a draft",
  "event.cancelled": "Cancelled an event",
  "event.shown": "Showed an event on the website",
  "event.hidden": "Hid an event from the website",
  "event.registration_opened": "Opened the registration of an event",
  "event.registration_closed": "Closed the registration of an event",
  "event.registration.deleted": "Deleted a registration",
  "event.pass.deleted": "Deleted an event pass",
  "event.passes_resent": "Sent all passes of an event again",
  "event.imported_registration.confirmed": "Confirmed an imported registration",
  "event.waitlist_removed": "Removed someone from a waiting list",
  "event.waitlist_payment_link_sent": "Offered a seat to someone on a waiting list",
  "event.test_deleted": "Deleted a test event",
  "event.test_run_cleaned": "Removed test data of an event",
  "event_notice.published": "Published an event notice",
  "event_notice.unpublished": "Took down an event notice",
  "event_notice.deleted": "Deleted an event notice",
  "attendance.checked_in": "Checked in an attendee",
  "registration.submitted": "Registered for an event",
  "registration.cancelled": "Cancelled a registration",
  "proposal.approved": "Approved an event proposal",
  "claim.active": "Approved a membership",
  "claim.pending_verification": "Asked for a membership to be checked",
  "claim.rejected": "Rejected a membership request",
  "member.invited": "Invited a member",
  "profile_sharing.enabled": "Showed their profile on CSC Profiles",
  "startup.published": "Published a startup",
  "startup.revision.submitted": "Sent changes to their startup",
  "startup.revision.approved": "Approved changes to a startup",
  "review.approved": "Approved a review",
  "review.rejected": "Rejected a review",
  "content.saved": "Edited a website text",
  "content.published": "Published a website text",
  "content.unpublished": "Took down a website text",
  "content.deleted": "Deleted a website text",
  "content.completed": "Marked something as completed",
  "collaboration.saved": "Saved a collaboration",
  "collaboration.organization_saved": "Saved an organisation",
  "notification.retry": "Sent a notification again",
  "notification.held": "Held back a notification",
  "notification.release_hold": "Released a held notification",
  "contact_message.answered": "Marked a contact message as answered",
  "contact_message.reopen": "Reopened a contact message",
  "contact_message.delete": "Deleted a contact message",
  "support_request.reply": "Answered a WhatsApp support request",
  "support_request.done": "Closed a WhatsApp support request",
  "support_request.reopen": "Reopened a WhatsApp support request",
  "support_request.delete": "Deleted a WhatsApp support request",
  "whatsapp_history.deleted": "Deleted the WhatsApp message history",
};

const NOUNS: Record<string, string> = { event: "an event", notice: "an event notice", update: "an update", community_update: "an update", collaboration: "a collaboration", opportunity: "an opportunity", resource: "a resource" };
const VERBS: Record<string, string> = { created: "Created", updated: "Edited", publish: "Published", published: "Published", unpublish: "Took down", archive: "Archived", delete: "Deleted" };

export function activitySentence(action: string): string {
  const known = SENTENCES[action];
  if (known) return known;
  const deleted = /^admin\.(\w+)\.permanently_deleted$/.exec(action)?.[1];
  if (deleted) return `Deleted ${NOUNS[deleted] ?? deleted} permanently`;
  const cms = /^(resource|opportunity|community_update)\.(\w+)$/.exec(action);
  if (cms && VERBS[cms[2]]) return `${VERBS[cms[2]]} ${NOUNS[cms[1]]}`;
  return action.replace(/[._]/g, " ").replace(/^./, (letter) => letter.toUpperCase());
}

interface LogRow {
  id: string;
  action: string;
  actor_id: string | null;
  target_type: string | null;
  target_id: string | null;
  after: Record<string, unknown> | null;
  created_at: string;
}

const text = (value: unknown): string => (typeof value === "string" ? value.trim() : "");
const isId = (value: string | null): value is string => /^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(value ?? "");

/** What else is worth knowing about an entry, for example how many records a download had. */
function activityDetails(row: LogRow): string {
  const after = row.after ?? {};
  const parts: string[] = [];
  if (row.action.startsWith("export.") && row.target_type === "export" && row.target_id) parts.push(`${row.target_id.toUpperCase()} file`);
  if (typeof after.passes === "number") parts.push(`${after.passes} ${after.passes === 1 ? "pass" : "passes"}`);
  if (typeof after.emails === "number") parts.push(`${after.emails} ${after.emails === 1 ? "email" : "emails"}`);
  if (typeof after.records === "number") parts.push(`${after.records} ${after.records === 1 ? "record" : "records"}`);
  if (after.filters && typeof after.filters === "object") parts.push(`Filters: ${Object.values(after.filters).join(", ")}`);
  if (row.action === "access.refused" && row.target_id) parts.push(permissionLabels[row.target_id as Permission] ?? row.target_id);
  if (text(after.role)) parts.push(roleLabels[after.role as AdminRole] ?? text(after.role));
  if (row.action === "settings.changed") parts.push(text(after.change), text(after.details));
  if (text(after.expense)) parts.push(text(after.expense));
  if (typeof after.amount_paise === "number") parts.push(formatRupees(after.amount_paise));
  if (typeof after.reportingPackage === "boolean") parts.push(after.reportingPackage ? "Reporting package added" : "Reporting package removed");
  if (text(after.organizers)) parts.push(text(after.organizers));
  else if (Array.isArray(after.organizers)) parts.push(after.organizers.join(", "));
  if (text(after.recipient)) parts.push(text(after.recipient));
  if (text(after.reference)) parts.push(text(after.reference));
  if (text(after.reason) && !row.action.startsWith("notification.")) parts.push(text(after.reason));
  return [...new Set(parts.filter(Boolean))].join(" · ");
}

export interface ActivityEntry {
  id: string;
  at: string;
  who: string;
  what: string;
  about: string;
  details: string;
}

/** Where the name of a record is kept, for entries that only have its id. */
const NAMES: Record<string, { table: string; column: string }> = {
  event: { table: "events", column: "title" },
  events: { table: "events", column: "title" },
  community_update: { table: "community_updates", column: "title" },
  collaboration: { table: "collaborations", column: "title" },
  resource: { table: "resources", column: "title" },
  opportunity: { table: "opportunities", column: "title" },
  claim: { table: "membership_claims", column: "full_name" },
  registration: { table: "event_registrations", column: "attendee_name" },
  event_registrations: { table: "event_registrations", column: "attendee_name" },
  startup: { table: "directory_startups", column: "name" },
  admin_role: { table: "profiles", column: "full_name" },
};

export async function loadActivity(opts: { group?: ActivityGroup; page?: number; pageSize?: number } = {}): Promise<{ entries: ActivityEntry[]; total: number }> {
  const db = createAdminClient() as unknown as SupabaseClient;
  const pageSize = opts.pageSize ?? 50;
  const from = (Math.max(1, opts.page ?? 1) - 1) * pageSize;
  const group: { patterns: readonly string[]; without?: readonly string[] } | undefined = ACTIVITY_GROUPS.find((g) => g.id === opts.group);

  let query = db.from("audit_logs").select("id,action,actor_id,target_type,target_id,after,created_at", { count: "exact" });
  if (group?.patterns.length) query = query.or(group.patterns.map((pattern) => `action.like.${pattern.replaceAll("%", "*")}`).join(","));
  for (const pattern of group?.without ?? []) query = query.not("action", "like", pattern);
  const { data, count, error } = await query.order("created_at", { ascending: false }).range(from, from + pageSize - 1);
  if (error) throw new Error(error.message);
  const rows = (data ?? []) as LogRow[];

  // The names of the people and records, one request per table.
  const wanted = new Map<string, { column: string; ids: Set<string> }>([["profiles", { column: "full_name", ids: new Set() }]]);
  for (const row of rows) {
    if (row.actor_id) wanted.get("profiles")!.ids.add(row.actor_id);
    const source = NAMES[row.target_type ?? ""];
    if (!source || !isId(row.target_id) || text(row.after?.title)) continue;
    if (!wanted.has(source.table)) wanted.set(source.table, { column: source.column, ids: new Set() });
    wanted.get(source.table)!.ids.add(row.target_id);
  }
  const names = new Map<string, string>();
  await Promise.all([...wanted].map(async ([table, { column, ids }]) => {
    if (!ids.size) return;
    const { data: found, error: failed } = await db.from(table).select(`id,${column}`).in("id", [...ids]);
    if (failed) console.warn("[activity] names unavailable:", table, failed.message);
    for (const record of (found ?? []) as unknown as Record<string, unknown>[]) names.set(`${table}:${record.id}`, text(record[column]));
  }));

  return {
    total: count ?? rows.length,
    entries: rows.map((row) => {
      const source = NAMES[row.target_type ?? ""];
      const about = text(row.after?.title) || text(row.after?.name) || (source && row.target_id ? names.get(`${source.table}:${row.target_id}`) ?? "" : "");
      const isPerson = source?.column === "full_name" || source?.column === "attendee_name";
      return {
        id: row.id,
        at: row.created_at,
        who: row.actor_id ? tidyName(names.get(`profiles:${row.actor_id}`) ?? "") || "Former account" : "Automatic",
        what: activitySentence(row.action),
        about: isPerson ? tidyName(about) : about,
        details: activityDetails(row),
      };
    }),
  };
}
