import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { permissionsFor, type AdminRole } from "@/lib/admin/permissions";

const state = vi.hoisted(() => ({ role: "admin" as string }));
vi.mock("@/lib/admin/team-group", () => ({ teamGroupLink: async () => "https://chat.whatsapp.com/SampleCode1234567890ab" }));
vi.mock("next/navigation", async (original) => ({ ...(await original<object>()), useRouter: () => ({ refresh: () => undefined }) }));
vi.mock("@/lib/admin/gate", () => ({
  requireAdminPagePermission: async () => ({ mode: "live", userId: "u1", roles: [state.role], permissions: permissionsFor([state.role as AdminRole]), displayName: "Someone" }),
  can: (ctx: { permissions: Set<string> }, permission: string) => ctx.permissions.has(permission),
}));

import AdminSettingsPage from "@/app/admin/(workspace)/settings/page";

describe("settings", () => {
  it("shows other administrators their own access, and not who has which role", async () => {
    state.role = "admin";
    render(await AdminSettingsPage());
    expect(screen.getByRole("heading", { name: "Your access" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Reserved for Vikash Saravanan" })).toBeInTheDocument();
    // The team's WhatsApp group is for every administrator, but only the Super Admin changes the link.
    expect(screen.getByRole("link", { name: /Open the Group/ })).toBeInTheDocument();
    expect(screen.queryByLabelText("Invite link")).not.toBeInTheDocument();
    expect(screen.queryByText("What each role may do")).not.toBeInTheDocument();
    expect(screen.queryByText("Who can open which page")).not.toBeInTheDocument();
  });

  it("shows the Super Admin what every role may do", async () => {
    state.role = "super_admin";
    render(await AdminSettingsPage());
    expect(screen.getByRole("heading", { name: "What each role may do" })).toBeInTheDocument();
    expect(screen.getByLabelText("Invite link")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Who can open which page" })).toBeInTheDocument();
    expect(screen.queryByText("Your access")).not.toBeInTheDocument();
  });
});
