import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));
const toastError = vi.hoisted(() => vi.fn());
vi.mock("sonner", () => ({ toast: { error: toastError, success: vi.fn() } }));

import { SurveyAnswersView } from "@/app/admin/(workspace)/community-data/[id]/answers-view";
import { CommunityDataDashboard } from "@/app/admin/(workspace)/community-data/dashboard";
import { ReservedProvider } from "@/components/admin/reserved";
import { rolePermissions, type AdminRole } from "@/lib/admin/permissions";
import type { CommunityDataFilter } from "@/lib/community-data/schema";
import type { CommunityMember, CommunityMemberPage } from "@/lib/community-data/service";

const fullRow: CommunityMember = {
  id: "11111111-1111-4111-8111-111111111111",
  full_name: "Startup Member",
  contact_number: "+91 98765 43210",
  email: "startup@example.test",
  city: "Coimbatore",
  member_category: "Startup Founder",
  business_or_idea_name: "Sample Startup",
  industry_sector: "Technology & Artificial Intelligence",
  industry_other: null,
  current_stage: "Prototype / MVP",
  description: "Building an education product.",
  support_needed: ["Startup Mentorship", "Investor / Funding Connections"],
  support_needed_other: null,
  biggest_challenge: "Finding customers.",
  website_url: "https://example.test",
  linkedin_url: "https://linkedin.com/in/example",
  portfolio_url: "https://portfolio.example.test",
  discovery_source: "CSC Event",
  discovery_source_other: null,
  preferred_contact_method: "WhatsApp",
  established_year: null,
  business_team_size: null,
  business_connections: null,
  business_connections_other: null,
  startup_team_structure: "Solo Founder",
  startup_support: ["Startup Mentorship"],
  startup_support_other: null,
  startup_current_focus: "Finishing the MVP.",
  seeking_cofounder: null,
  idea_support: null,
  idea_support_other: null,
  idea_problem_statement: null,
  consent_at: "2026-11-09T10:00:00.000Z",
  submission_source: "member_onboarding_survey",
  created_at: "2026-11-09T10:00:00.000Z",
};

const legacyRow: CommunityMember = {
  id: "22222222-2222-4222-8222-222222222222",
  full_name: "Legacy Member",
  contact_number: "+91 90000 00000",
  email: "legacy@example.test",
  city: null,
  member_category: "Established Business",
  business_or_idea_name: "Legacy Traders",
  industry_sector: null,
  industry_other: null,
  current_stage: null,
  description: "Legacy submission.",
  support_needed: null,
  support_needed_other: null,
  biggest_challenge: null,
  website_url: null,
  linkedin_url: null,
  portfolio_url: null,
  discovery_source: null,
  discovery_source_other: null,
  preferred_contact_method: null,
  established_year: null,
  business_team_size: null,
  business_connections: null,
  business_connections_other: null,
  startup_team_structure: null,
  startup_support: null,
  startup_support_other: null,
  startup_current_focus: null,
  seeking_cofounder: null,
  idea_support: null,
  idea_support_other: null,
  idea_problem_statement: null,
  consent_at: "2026-10-01T10:00:00.000Z",
  submission_source: "member_onboarding_survey",
  created_at: "2026-10-01T10:00:00.000Z",
};

const baseFilter: CommunityDataFilter = { sort: "newest", page: 1, pageSize: 25 };
const page: CommunityMemberPage = { rows: [fullRow, legacyRow], total: 2, page: 1, pageSize: 25 };
const summary = { total: 2, establishedBusiness: 1, startupFounder: 1, ideaStage: 0 };

function renderDashboard(filter: CommunityDataFilter = baseFilter, role: AdminRole = "super_admin") {
  return render(
    <ReservedProvider permissions={rolePermissions[role]}>
      <CommunityDataDashboard initialFilter={filter} page={page} summary={summary} canExport />
    </ReservedProvider>,
  );
}

beforeEach(() => {
  push.mockReset();
  toastError.mockReset();
  vi.unstubAllGlobals();
});

describe("community data: the list", () => {
  it("shows the four totals, every filter and the most important answers of each person", () => {
    renderDashboard();
    for (const label of ["All Answers", "Startup Founders", "Established Businesses"]) expect(screen.getByText(label)).toBeInTheDocument();
    for (const label of ["Search", "Category", "City", "Industry", "Stage", "Support Needed", "Sort", "Submitted From", "Submitted To", "Per page"]) expect(screen.getByLabelText(label)).toBeInTheDocument();
    const table = screen.getByRole("table");
    for (const header of ["Name and Business", "Category", "Industry and Stage", "City", "Contact", "Submitted"]) {
      expect(within(table).getByRole("columnheader", { name: header })).toBeInTheDocument();
    }
    expect(within(table).getByText("Coimbatore")).toBeInTheDocument();
    expect(within(table).getAllByText("Not given").length).toBeGreaterThan(0);
  });

  it("navigates with every active filter when applying", () => {
    renderDashboard();
    fireEvent.change(screen.getByLabelText("City"), { target: { value: "Coimbatore" } });
    fireEvent.change(screen.getByLabelText("Industry"), { target: { value: "Technology & Artificial Intelligence" } });
    fireEvent.change(screen.getByLabelText("Stage"), { target: { value: "Prototype / MVP" } });
    fireEvent.change(screen.getByLabelText("Support Needed"), { target: { value: "Startup Mentorship" } });
    fireEvent.change(screen.getByLabelText("Submitted From"), { target: { value: "2026-11-01" } });
    fireEvent.change(screen.getByLabelText("Submitted To"), { target: { value: "2026-11-09" } });
    fireEvent.click(screen.getByRole("button", { name: "Apply" }));
    expect(push).toHaveBeenCalledTimes(1);
    const target = String(push.mock.calls[0][0]);
    for (const part of ["city=Coimbatore", "industry=Technology+%26+Artificial+Intelligence", "stage=Prototype+%2F+MVP", "support=Startup+Mentorship", "from=2026-11-01", "to=2026-11-09"]) expect(target).toContain(part);
  });

  it("opens a full page for each person and keeps the filters in the address", () => {
    renderDashboard({ ...baseFilter, city: "Coimbatore" });
    const links = screen.getAllByRole("link", { name: /Startup Member/ });
    expect(links.length).toBeGreaterThan(0);
    for (const link of links) expect(link).toHaveAttribute("href", `/admin/community-data/${fullRow.id}?city=Coimbatore`);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("downloads exactly the filtered list, and shows the reason when that fails", async () => {
    const fetchFile = vi.fn(async () => Response.json({ error: "Too many reports were requested. Please wait and try again." }, { status: 429 }));
    vi.stubGlobal("fetch", fetchFile);
    renderDashboard({ ...baseFilter, city: "Coimbatore", page: 2 });
    fireEvent.click(screen.getByRole("button", { name: "Download PDF" }));
    await waitFor(() => expect(toastError).toHaveBeenCalledWith("Too many reports were requested. Please wait and try again."));
    expect(fetchFile).toHaveBeenCalledWith("/api/admin/community-data/export?city=Coimbatore&format=pdf", expect.anything());
    fireEvent.click(screen.getByRole("button", { name: "Download CSV" }));
    await waitFor(() => expect(fetchFile).toHaveBeenLastCalledWith("/api/admin/community-data/export?city=Coimbatore&format=csv", expect.anything()));
  });

  it("tells every other administrator who can download, and asks the server for nothing", async () => {
    const fetchFile = vi.fn();
    vi.stubGlobal("fetch", fetchFile);
    renderDashboard(baseFilter, "admin");
    fireEvent.click(screen.getByRole("button", { name: "Download PDF" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("Only Vikash Saravanan can do this")).toBeInTheDocument();
    expect(dialog).toHaveTextContent("Downloading the community data is reserved for Vikash Saravanan, Chief Technology Officer and Technology Partner of the Coimbatore Startup Community.");
    fireEvent.click(within(dialog).getByRole("button", { name: "OK" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(fetchFile).not.toHaveBeenCalled();
  });
});

describe("community data: the page of one person", () => {
  it("shows every answer with the question from the survey", () => {
    render(<SurveyAnswersView filters="city=Coimbatore" details={{ member: fullRow, previous: null, next: legacyRow.id, sameEmail: [{ id: legacyRow.id, created_at: legacyRow.created_at }] }} />);
    expect(screen.getByRole("heading", { level: 1, name: "Startup Member" })).toBeInTheDocument();
    for (const section of ["Business, startup or idea", "About the startup", "Interests and support", "Additional information"]) expect(screen.getByRole("region", { name: section })).toBeInTheDocument();
    for (const answer of ["Building an education product.", "Solo Founder", "Finishing the MVP.", "Finding customers.", "CSC Event", "Investor / Funding Connections"]) expect(screen.getByText(answer)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /linkedin.com\/in\/example/ })).toHaveAttribute("href", "https://linkedin.com/in/example");
    expect(screen.getByText("+91 98765 43210")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Write on WhatsApp" })).toHaveAttribute("href", "https://wa.me/919876543210");
    expect(screen.getByRole("link", { name: /Next/ })).toHaveAttribute("href", `/admin/community-data/${legacyRow.id}?city=Coimbatore`);
    expect(screen.queryByRole("link", { name: /Previous/ })).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Back to Community Data/ })).toHaveAttribute("href", "/admin/community-data?city=Coimbatore");
    expect(screen.getByText(/The same email address was used for another entry/)).toBeInTheDocument();
  });

  it("says what was not answered instead of leaving gaps, also for old entries", () => {
    render(<SurveyAnswersView filters="" details={{ member: legacyRow, previous: null, next: null, sameEmail: [] }} />);
    expect(screen.getByRole("region", { name: "About the established business" })).toBeInTheDocument();
    expect(screen.getAllByText("Not answered").length).toBeGreaterThan(8);
    expect(screen.queryByText(/same email address/)).not.toBeInTheDocument();
  });
});
