import type { CommunityMember } from "@/lib/community-data/service";
import { csvDateTime, csvPhone, csvText } from "@/lib/csv";

const list = (value: readonly string[] | null | undefined) => (value ?? []).join("; ");

/** Every question of the survey with its answer. The order follows the form. */
const COLUMNS: [header: string, value: (row: CommunityMember) => unknown][] = [
  ["Full Name", (r) => r.full_name],
  ["Contact Number", (r) => csvPhone(r.contact_number)],
  ["Email Address", (r) => r.email],
  ["City", (r) => r.city],
  ["Member Category", (r) => r.member_category],
  ["Business / Idea Name", (r) => r.business_or_idea_name],
  ["Industry Sector", (r) => r.industry_sector],
  ["Industry (Other Specified)", (r) => r.industry_other],
  ["Current Stage", (r) => r.current_stage],
  ["Description", (r) => r.description],
  ["Support Needed", (r) => list(r.support_needed)],
  ["Support Needed (Other Specified)", (r) => r.support_needed_other],
  ["Biggest Challenge", (r) => r.biggest_challenge],
  ["Website URL", (r) => r.website_url],
  ["LinkedIn URL", (r) => r.linkedin_url],
  ["Portfolio URL", (r) => r.portfolio_url],
  ["Found CSC Through", (r) => r.discovery_source],
  ["Found CSC Through (Other Specified)", (r) => r.discovery_source_other],
  ["Preferred Contact Method", (r) => r.preferred_contact_method],
  ["Established Year", (r) => r.established_year],
  ["Business Team Size", (r) => r.business_team_size],
  ["Business Connections", (r) => list(r.business_connections)],
  ["Business Connections (Other Specified)", (r) => r.business_connections_other],
  ["Startup Team Structure", (r) => r.startup_team_structure],
  ["Startup Support", (r) => list(r.startup_support)],
  ["Startup Support (Other Specified)", (r) => r.startup_support_other],
  ["Startup Current Focus", (r) => r.startup_current_focus],
  ["Looking for a Co-Founder", (r) => r.seeking_cofounder],
  ["Idea Support", (r) => list(r.idea_support)],
  ["Idea Support (Other Specified)", (r) => r.idea_support_other],
  ["Idea Problem Statement", (r) => r.idea_problem_statement],
  ["Submitted On (India Time)", (r) => csvDateTime(r.created_at)],
  ["Privacy Consent On (India Time)", (r) => csvDateTime(r.consent_at)],
];

export const COMMUNITY_DATA_CSV_HEADERS = COLUMNS.map(([header]) => header);

export function communityDataCsv(rows: CommunityMember[]): string {
  return csvText([COMMUNITY_DATA_CSV_HEADERS, ...rows.map((row) => COLUMNS.map(([, value]) => value(row)))]);
}
