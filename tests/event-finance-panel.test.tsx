import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";

const mocks = vi.hoisted(() => ({ refresh: vi.fn(), requestJson: vi.fn(), success: vi.fn(), error: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: mocks.refresh }) }));
vi.mock("sonner", () => ({ toast: { success: mocks.success, error: mocks.error } }));
vi.mock("@/lib/client/request", async (original) => ({ ...(await original<object>()), requestJson: mocks.requestJson }));

import { EventFinancePanel } from "../src/components/admin/payments/event-finance-panel";
import { computeFinancials } from "../src/lib/finance/event-finance";
import type { FinancePanelEvent } from "../src/lib/finance/panel-types";

const partners = [{ key: "csc", name: "Coimbatore Startup Community", logo: null }, { key: "new_college", name: "New College", logo: null }];

function event(closedAt: string | null): FinancePanelEvent {
  const summary = computeFinancials({ grossPaise: 100_000, refundedPaise: 0, gatewayFeePaise: 4_000, pgTaxPaise: 0, partners, reimbursedPartners: [], expenses: [] });
  return {
    id: "22222222-2222-4222-8222-222222222222", title: "Founder Meetup", paymentCount: 1, attendeeCount: 1, feesComplete: true, warnings: [],
    closedAt, reportDate: null, expenses: [],
    summary: { ...summary, partners: summary.partners.map(({ logo, ...p }) => ({ ...p, hasLogo: Boolean(logo) })) },
  };
}

beforeEach(() => Object.values(mocks).forEach((m) => m.mockReset()));

describe("event finance panel", () => {
  it("shows only the name of a closed event until Open is pressed", () => {
    render(<EventFinancePanel events={[event("2026-12-24T00:00:00Z")]} canEdit />);
    expect(screen.getByText("Founder Meetup")).toBeInTheDocument();
    expect(screen.queryByText("Gross collection")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Open" }));
    expect(screen.getByText("Gross collection")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Add entry/ })).toBeNull();
    expect(screen.getByRole("button", { name: /Reopen event finance and revenue split/ })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Hide" }));
    expect(screen.queryByText("Gross collection")).toBeNull();
  });

  it("names the event's own organizers and keeps the receipt optional", () => {
    render(<EventFinancePanel events={[event(null)]} canEdit />);
    expect(screen.getByRole("cell", { name: /New College/ })).toBeInTheDocument();
    expect(screen.queryByText(/Rotaract|She Builds/)).toBeNull();
    expect(screen.getByLabelText("Receipt (optional)")).not.toBeRequired();
    expect(screen.getByRole("link", { name: /Change organizations/ })).toHaveAttribute("href", "/admin/events/22222222-2222-4222-8222-222222222222/edit#organizers");
  });

  it("closes only after confirmation, and says so only when it was saved", async () => {
    mocks.requestJson.mockRejectedValueOnce(new Error("Could not close the event finance."));
    render(<EventFinancePanel events={[event(null)]} canEdit />);
    fireEvent.click(screen.getByRole("button", { name: /Close event finance and revenue split/ }));
    expect(mocks.requestJson).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: /Yes, close it/ }));
    await waitFor(() => expect(mocks.error).toHaveBeenCalled());
    expect(mocks.success).not.toHaveBeenCalled();
    mocks.requestJson.mockResolvedValueOnce({ ok: true });
    fireEvent.click(screen.getByRole("button", { name: /Yes, close it/ }));
    await waitFor(() => expect(mocks.success).toHaveBeenCalledWith("Event finance and revenue split closed."));
  });
});
