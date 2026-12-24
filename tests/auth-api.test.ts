// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createAccountStore } from "./account-store-double";
const { sb, recovery, mail, box } = vi.hoisted(() => ({
  sb: { auth: { signInWithPassword: vi.fn(), signUp: vi.fn(), resetPasswordForEmail: vi.fn(), resend: vi.fn(), getUser: vi.fn(), updateUser: vi.fn(), signOut: vi.fn(), reauthenticate: vi.fn(), verifyOtp: vi.fn() } },
  recovery: { hasRecovery: vi.fn(), clearRecovery: vi.fn(), authorizeRecovery: vi.fn() },
  mail: vi.fn(),
  box: { store: null as unknown as ReturnType<typeof import("./account-store-double").createAccountStore> },
}));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => sb }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => box.store.admin }));
vi.mock("@/lib/auth/recovery", () => recovery);
vi.mock("@/lib/notifications/config", () => ({ emailConfiguration: () => ({ base: "https://csc.example", support: "team@example.test", enabled: true }) }));
vi.mock("@/lib/notifications/email", async (original) => ({ ...(await original<Record<string, unknown>>()), sendCommunityEmail: mail }));
import { POST } from "@/app/api/auth/[action]/route";
import { GET as confirm } from "@/app/auth/confirm/route";
let ip = 0;
function request(action: string, body: object, origin = "https://csc.example") {
  return POST(new Request(`https://csc.example/api/auth/${action}`, { method: "POST", headers: { Origin: origin, "Content-Type": "application/json", "x-forwarded-for": `test-${ip++}` }, body: JSON.stringify(body) }), { params: Promise.resolve({ action }) });
}
beforeEach(() => { vi.resetAllMocks(); mail.mockResolvedValue(undefined); box.store = createAccountStore(); sb.auth.getUser.mockResolvedValue({ data: { user: { id: "member-a", email_confirmed_at: "2026-01-01" } } }); });
describe("server auth boundary", () => {
  it("rejects cross-origin changes before sending credentials", async () => {
    expect((await request("login", { email: "a@example.test", password: "secret" }, "https://evil.test")).status).toBe(400);
    expect(sb.auth.signInWithPassword).not.toHaveBeenCalled();
  });
  it("rejects weak signup server-side", async () => {
    expect((await request("signup", { email: "a@example.test", password: "weak" })).status).toBe(422);
    expect(sb.auth.signUp).not.toHaveBeenCalled();
  });
  it("uses a generic login failure", async () => {
    sb.auth.signInWithPassword.mockResolvedValue({ error: { code: "invalid_credentials", message: "internal detail" } });
    const r = await request("login", { email: "a@example.test", password: "wrong" });
    expect(r.status).toBe(401); expect(JSON.stringify(await r.json())).not.toContain("internal detail");
  });
  it("does not allow an ordinary session to reset a password", async () => {
    recovery.hasRecovery.mockResolvedValue(false);
    expect((await request("reset", { password: "Strong-passphrase-42", confirmPassword: "Strong-passphrase-42" })).status).toBe(403);
    expect(sb.auth.updateUser).not.toHaveBeenCalled();
  });
  it("updates a verified recovery session and revokes sessions", async () => {
    recovery.hasRecovery.mockResolvedValue(true); sb.auth.updateUser.mockResolvedValue({ error: null }); sb.auth.signOut.mockResolvedValue({ error: null });
    expect((await request("reset", { password: "Strong-passphrase-42", confirmPassword: "Strong-passphrase-42" })).status).toBe(200);
    expect(recovery.clearRecovery).toHaveBeenCalled(); expect(sb.auth.signOut).toHaveBeenCalledWith({ scope: "global" });
  });
  it("requires a signed-in session for password changes", async () => {
    sb.auth.getUser.mockResolvedValue({ data: { user: null }, error: null });
    expect((await request("change-password", {})).status).toBe(401);
    expect(sb.auth.updateUser).not.toHaveBeenCalled();
  });
  it("requires the emailed security code (nonce) and a confirmed new password before changing it", async () => {
    sb.auth.getUser.mockResolvedValue({ data: { user: { id: "a" } } });
    // No code at all.
    expect((await request("change-password", { newPassword: "Strong-passphrase-42", confirmPassword: "Strong-passphrase-42" })).status).toBe(422);
    // A code, but mismatched confirmation.
    expect((await request("change-password", { newPassword: "Strong-passphrase-42", confirmPassword: "different", nonce: "123456" })).status).toBe(422);
    expect(sb.auth.updateUser).not.toHaveBeenCalled();
  });
  it("does not reveal account existence during recovery", async () => {
    sb.auth.resetPasswordForEmail.mockResolvedValue({ error: { code: "user_not_found" } });
    expect(await (await request("recover", { email: "unknown@example.test" })).json()).toEqual({ ok: true });
  });
  it("rejects invalid/reused verification tokens", async () => {
    sb.auth.verifyOtp.mockResolvedValue({ data: {}, error: { message: "expired" } });
    const r = await confirm(new Request("https://csc.example/auth/confirm?token_hash=expired&type=signup"));
    expect(r.headers.get("location")).toBe("https://csc.example/login?error=invalid_link");
  });
  it("only grants recovery after Supabase validates a recovery token", async () => {
    sb.auth.verifyOtp.mockResolvedValue({ data: { user: { id: "a" } }, error: null }); recovery.authorizeRecovery.mockResolvedValue(true);
    const r = await confirm(new Request("https://csc.example/auth/confirm?token_hash=valid&type=recovery"));
    expect(recovery.authorizeRecovery).toHaveBeenCalledWith("a"); expect(r.headers.get("location")).toBe("https://csc.example/reset-password");
  });
});

describe("creating an account", () => {
  const form = { fullName: "New Person", email: "new@example.test", phone: "98765 43210", password: "Strong-passphrase-42", confirmPassword: "Strong-passphrase-42", acceptTerms: true };
  const mailFailure = { data: { user: null }, error: { code: "over_email_send_rate_limit", message: "email rate limit exceeded" } };

  it("saves the number as typed, not as confirmed", async () => {
    box.store.state.accounts = [{ id: "n", email: "new@example.test" }];
    sb.auth.signUp.mockResolvedValue({ data: { user: { id: "n", identities: [{}] } }, error: null });
    expect((await request("signup", form)).status).toBe(200);
    expect(box.store.state.accounts[0]).toMatchObject({ phone: "919876543210" });
    expect(box.store.state.accounts[0].verified).toBeFalsy();
    expect(mail).not.toHaveBeenCalled();
  });

  it("changes nothing when the address already has an account", async () => {
    box.store.state.accounts = [{ id: "real", email: "new@example.test", phone: "9000000001" }];
    sb.auth.signUp.mockResolvedValue({ data: { user: { id: "made-up", identities: [] } }, error: null });
    expect((await request("signup", form)).status).toBe(409);
    expect(box.store.state.accounts).toEqual([{ id: "real", email: "new@example.test", phone: "9000000001" }]);
  });

  it("sends its own confirmation link when the account service cannot, and never opens the account without it", async () => {
    sb.auth.signUp.mockResolvedValue(mailFailure);
    expect((await request("signup", form)).status).toBe(200);
    expect(mail).toHaveBeenCalledTimes(1);
    expect(mail.mock.calls[0][0]).toMatchObject({ to: "new@example.test", subject: "Confirm Your CSC Circle Account" });
    expect(mail.mock.calls[0][0].text).toContain("https://csc.example/auth/confirm?token_hash=token-for-new%40example.test&type=signup");
    expect(box.store.admin.auth.admin.createUser).not.toHaveBeenCalled();
    expect(box.store.admin.auth.admin.updateUserById).not.toHaveBeenCalled();
  });

  it("does not go around a refused verification challenge", async () => {
    sb.auth.signUp.mockResolvedValue({ data: { user: null }, error: { code: "captcha_failed", message: "captcha protection: request disallowed" } });
    expect((await request("signup", form)).status).toBe(400);
    expect(box.store.admin.auth.admin.generateLink).not.toHaveBeenCalled();
    expect(mail).not.toHaveBeenCalled();
  });
});

describe("recovery and confirmation emails when the account service cannot send", () => {
  const failed = { error: { code: "over_email_send_rate_limit", message: "email rate limit exceeded" } };

  it("sends a recovery link that our confirmation page accepts, and stays silent about unknown addresses", async () => {
    box.store.state.accounts = [{ id: "a", email: "a@example.test", name: "A Member" }];
    sb.auth.resetPasswordForEmail.mockResolvedValue(failed);
    expect(await (await request("recover", { email: "A@example.test" })).json()).toEqual({ ok: true });
    expect(mail.mock.calls[0][0].text).toContain("/auth/confirm?token_hash=token-for-a%40example.test&type=recovery");
    expect(await (await request("recover", { email: "unknown@example.test" })).json()).toEqual({ ok: true });
    expect(mail).toHaveBeenCalledTimes(1);
  });

  it("sends a new confirmation link only while the address is unconfirmed", async () => {
    box.store.state.accounts = [{ id: "a", email: "a@example.test" }, { id: "b", email: "b@example.test", confirmed: false }];
    sb.auth.resend.mockResolvedValue(failed);
    await request("resend", { email: "a@example.test" });
    expect(mail).not.toHaveBeenCalled();
    await request("resend", { email: "b@example.test" });
    expect(mail.mock.calls[0][0]).toMatchObject({ to: "b@example.test", subject: "Confirm Your CSC Circle Account" });
  });
});

describe("changing the password in the profile", () => {
  const passwords = { newPassword: "Strong-passphrase-42", confirmPassword: "Strong-passphrase-42" };
  const sentCode = () => mail.mock.calls.at(-1)![0].text.match(/\b\d{6}\b/)![0] as string;
  beforeEach(() => {
    box.store.state.accounts = [{ id: "a", email: "a@example.test", password: "old" }];
    sb.auth.getUser.mockResolvedValue({ data: { user: { id: "a", email: "a@example.test" } }, error: null });
    sb.auth.signOut.mockResolvedValue({ error: null });
  });

  it("needs the code from the member's own inbox, which works once", async () => {
    expect((await request("reauthenticate", {})).status).toBe(200);
    expect(mail.mock.calls[0][0].to).toBe("a@example.test");
    const wrong = sentCode() === "111111" ? "222222" : "111111";
    expect((await request("change-password", { ...passwords, nonce: wrong })).status).toBe(401);
    expect(box.store.state.accounts[0].password).toBe("old");

    expect(await (await request("change-password", { ...passwords, nonce: sentCode() })).json()).toEqual({ ok: true, sessionsRevoked: true });
    expect(box.store.state.accounts[0].password).toBe("Strong-passphrase-42");
    expect(sb.auth.signOut).toHaveBeenCalledWith({ scope: "global" });
    expect((await request("change-password", { ...passwords, nonce: sentCode() })).status).toBe(401);
  });

  it("asks for an email address first when the account has none", async () => {
    sb.auth.getUser.mockResolvedValue({ data: { user: { id: "a", email: "phone_919876543210@login.csc.internal" } }, error: null });
    expect((await request("reauthenticate", {})).status).toBe(409);
    expect(mail).not.toHaveBeenCalled();
  });

  it("says so when the code could not be sent", async () => {
    mail.mockRejectedValue(new Error("smtp down"));
    expect((await request("reauthenticate", {})).status).toBe(502);
  });
});
