import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";

const refresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));

import { AdminInvitationAcceptance } from "@/components/admin/admin-invitation-acceptance";
import { mayOpen, navGroups } from "@/components/admin/admin-nav";
import { permissionLabels, RESERVED_PERMISSIONS, roleHasPermission, rolePermissions, type AdminRole } from "@/lib/admin/permissions";

const calls: { url: string; init: RequestInit }[] = [];
let answer: (url: string, method: string) => Response;
const invitation = { role: "admin", expiresAt: "2026-12-27T10:00:00Z" };

beforeEach(() => {
  calls.length = 0;
  refresh.mockReset();
  window.history.replaceState(null, "", `/admin/accept-invitation?token=${"A".repeat(43)}`);
  answer = (url, method) => Response.json(url.endsWith("exchange") || method === "POST" ? { ok: true } : { authenticated: true, email: "team@example.test", invitation });
  vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit = {}) => { calls.push({ url, init }); return answer(url, init.method ?? "GET"); }));
});

const sent = () => calls.filter(({ url, init }) => url.endsWith("/accept") && init.method === "POST");

describe("activating an administrator invitation", () => {
  it("shows the role, then every permission, and activates only in the last step", async () => {
    render(<AdminInvitationAcceptance />);
    expect(await screen.findByRole("heading", { level: 1, name: "You are invited to the CSC Circle administration team" })).toBeInTheDocument();
    expect(window.location.search).toBe(""); // the secret token is not left in the address
    expect(screen.getByText("Admin")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Activate" })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(screen.getByRole("heading", { level: 1, name: "What you may do as Admin" })).toBeInTheDocument();
    for (const permission of [...rolePermissions.admin, ...RESERVED_PERMISSIONS]) expect(screen.getByText(permissionLabels[permission])).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Reserved for Vikash Saravanan" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "OK, Next" }));
    expect(screen.getByText("team@example.test")).toBeInTheDocument();
    expect(sent()).toHaveLength(0);
    fireEvent.click(screen.getByRole("button", { name: "Activate" }));
    expect(await screen.findByRole("heading", { level: 1, name: "Your access is active" })).toBeInTheDocument();
    expect(sent()).toHaveLength(1);
    expect(screen.getByRole("link", { name: "Open the Admin Dashboard" })).toHaveAttribute("href", "/admin");
  });

  it("says why when the access could not be activated, and never claims success", async () => {
    answer = (url, method) => method === "POST" && url.endsWith("/accept")
      ? Response.json({ error: "This invitation belongs to another email address, or it was already used." }, { status: 403 })
      : Response.json(url.endsWith("exchange") ? { ok: true } : { authenticated: true, email: "other@example.test", invitation });
    render(<AdminInvitationAcceptance />);
    fireEvent.click(await screen.findByRole("button", { name: "Next" }));
    fireEvent.click(screen.getByRole("button", { name: "OK, Next" }));
    fireEvent.click(screen.getByRole("button", { name: "Activate" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("belongs to another email address");
    expect(screen.queryByText("Your access is active")).not.toBeInTheDocument();
  });

  it("lets people who are not signed in read everything first, and brings them back to the last step", async () => {
    answer = (url) => Response.json(url.endsWith("exchange") ? { ok: true } : { authenticated: false, email: null, invitation });
    const { unmount } = render(<AdminInvitationAcceptance />);
    fireEvent.click(await screen.findByRole("button", { name: "Next" }));
    fireEvent.click(screen.getByRole("button", { name: "OK, Next" }));
    expect(screen.queryByRole("button", { name: "Activate" })).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Sign In" })).toHaveAttribute("href", `/login?next=${encodeURIComponent("/admin/accept-invitation?step=3")}`);
    unmount();

    window.history.replaceState(null, "", "/admin/accept-invitation?step=3");
    answer = () => Response.json({ authenticated: true, email: "team@example.test", invitation });
    render(<AdminInvitationAcceptance />);
    expect(await screen.findByRole("button", { name: "Activate" })).toBeInTheDocument();
  });

  it("explains an invitation that is used, withdrawn or expired", async () => {
    answer = () => Response.json({ error: "This invitation is invalid, expired, revoked, or not ready for acceptance." }, { status: 410 });
    render(<AdminInvitationAcceptance />);
    await waitFor(() => expect(screen.getByRole("heading", { level: 1, name: "This invitation cannot be opened" })).toBeInTheDocument());
    expect(screen.queryByRole("button", { name: "Next" })).not.toBeInTheDocument();
  });
});

describe("the admin menu", () => {
  const pagesOf = (role: AdminRole) => navGroups.flatMap((group) => group.items).filter((item) => mayOpen(item, (permission) => roleHasPermission(role, permission))).map((item) => item.label);

  it("shows invitations and roles to nobody but the Super Admin", () => {
    const secret = ["Administrator Invitations", "Roles & Permissions"];
    for (const role of Object.keys(rolePermissions) as AdminRole[]) {
      const seen = pagesOf(role).filter((label) => secret.includes(label));
      expect(seen, role).toEqual(role === "super_admin" ? secret : []);
    }
  });

  it("shows every other page to the team role", () => {
    expect(pagesOf("admin")).toEqual(pagesOf("super_admin").filter((label) => !["Administrator Invitations", "Roles & Permissions"].includes(label)));
  });
});
