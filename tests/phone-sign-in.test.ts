// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createAccountStore } from "./account-store-double";

const m = vi.hoisted(() => ({
  store: null as unknown as ReturnType<typeof import("./account-store-double").createAccountStore>,
  whatsapp: vi.fn(),
  codeEmail: vi.fn(),
  changedNotice: vi.fn(),
  verifiedNotice: vi.fn(),
  signedInAs: null as { id: string; email: string } | null,
  sessions: [] as string[],
  maintenance: false,
}));
vi.mock("server-only", () => ({}));
vi.mock("next/server", async (original) => ({ ...(await original<typeof import("next/server")>()), after: (run: () => unknown) => void run() }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => m.store.admin }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: {
      getUser: async () => ({ data: { user: m.signedInAs }, error: null }),
      verifyOtp: async ({ token_hash }: { token_hash: string }) => (m.sessions.push(token_hash), { error: null }),
    },
  }),
}));
vi.mock("@/lib/notifications/whatsapp-outbox", () => ({ enqueueWhatsAppNotification: m.whatsapp }));
vi.mock("@/lib/auth/security-code", () => ({ sendSecurityCodeEmail: m.codeEmail, sendEmailChangedNotice: m.changedNotice }));
vi.mock("@/lib/services/phone-verification-notifications", () => ({ notifyPhoneVerifiedSuccess: m.verifiedNotice }));
vi.mock("@/lib/services/system-settings", () => ({
  getWhatsAppLockConfig: async () => ({ locked: false, unlockEpochMs: 0, reason: "" }),
  getWebsiteMaintenanceConfig: async () => ({ enabled: m.maintenance }),
}));
vi.mock("@/lib/services/member/context", () => ({ getMemberContext: async () => (m.signedInAs ? { mode: "live", user: m.signedInAs } : { mode: "closed", user: null }) }));
vi.mock("@/lib/whatsapp/sending", () => ({ WHATSAPP_SENDING_ENABLED: true }));

import { POST as sendCode } from "@/app/api/auth/phone/send-otp/route";
import { POST as signIn } from "@/app/api/auth/phone/verify-otp/route";
import { POST as sendEmailCode } from "@/app/api/auth/phone/link-email/send-code/route";
import { POST as linkEmail } from "@/app/api/auth/phone/link-email/route";
import { POST as sendMemberCode } from "@/app/api/member/phone/send-otp/route";
import { POST as confirmMemberPhone } from "@/app/api/member/phone/verify-otp/route";

const PHONE = "9876543210";
const NUMBER = `91${PHONE}`;
const PLACEHOLDER = `phone_${NUMBER}@login.csc.internal`;

async function call(handler: (r: Request) => Promise<Response>, body: object) {
  const response = await handler(
    new Request("https://csc.example/api/x", { method: "POST", headers: { Origin: "https://csc.example", "Content-Type": "application/json", "x-forwarded-for": "10.0.0.1" }, body: JSON.stringify(body) }),
  );
  return { status: response.status, body: await response.json() };
}
const account = (id: string) => m.store.state.accounts.find((a) => a.id === id);
const whatsappCode = () => m.whatsapp.mock.calls.at(-1)![0].templateVariables[0] as string;
const emailedCode = () => m.codeEmail.mock.calls.at(-1)![0].code as string;

beforeEach(() => {
  vi.clearAllMocks();
  m.store = createAccountStore();
  m.whatsapp.mockResolvedValue({ success: true, delivered: true });
  m.codeEmail.mockResolvedValue(undefined);
  m.changedNotice.mockResolvedValue(undefined);
  m.verifiedNotice.mockResolvedValue(undefined);
  Object.assign(m, { signedInAs: null, sessions: [], maintenance: false });
});

describe("the code itself", () => {
  it("goes out with the approved template, only to the number, and works once", async () => {
    m.store.state.accounts = [{ id: "a", email: "member@example.com", phone: PHONE, verified: true }];
    expect((await call(sendCode, { phone: PHONE, channel: "whatsapp" })).status).toBe(200);
    expect(m.whatsapp.mock.calls[0][0]).toMatchObject({ recipientPhone: NUMBER, templateName: "csc_login_otp", templateButtonParameter: whatsappCode() });
    expect(m.codeEmail).not.toHaveBeenCalled();

    expect((await call(signIn, { phone: PHONE, code: whatsappCode() })).status).toBe(200);
    expect((await call(signIn, { phone: PHONE, code: whatsappCode() })).status).toBe(401);
  });

  it("is refused when it is wrong or older than ten minutes", async () => {
    await call(sendCode, { phone: PHONE });
    const wrong = whatsappCode() === "111111" ? "222222" : "111111";
    expect((await call(signIn, { phone: PHONE, code: wrong })).status).toBe(401);
    m.store.state.outbox[0].created_at = new Date(Date.now() - 11 * 60_000).toISOString();
    expect((await call(signIn, { phone: PHONE, code: whatsappCode() })).status).toBe(401);
    expect(m.sessions).toEqual([]);
  });

  it("opens one session when it is sent twice at the same moment", async () => {
    m.store.state.accounts = [{ id: "a", email: "member@example.com", phone: PHONE, verified: true }];
    await call(sendCode, { phone: PHONE });
    const both = await Promise.all([1, 2].map(() => call(signIn, { phone: PHONE, code: whatsappCode() })));
    expect(both.map((r) => r.status).sort()).toEqual([200, 401]);
  });

  it("closes every other open code for the number once one was used", async () => {
    await call(sendCode, { phone: PHONE });
    const first = whatsappCode();
    await call(sendCode, { phone: PHONE });
    expect((await call(signIn, { phone: PHONE, code: whatsappCode() })).status).toBe(200);
    expect((await call(signIn, { phone: PHONE, code: first })).status).toBe(401);
    expect(m.store.state.outbox.every((row) => JSON.stringify(row.message_payload) === "{}")).toBe(true);
  });

  it("serves thirty people at the same time, each with their own code", async () => {
    const phones = Array.from({ length: 30 }, (_, i) => `98420${10000 + i}`);
    m.store.state.accounts = phones.map((phone, i) => ({ id: `m${i}`, email: `m${i}@example.com`, phone, verified: true }));
    await Promise.all(phones.map((phone) => call(sendCode, { phone })));
    const codeFor = (phone: string) => m.whatsapp.mock.calls.find((c) => c[0].recipientPhone === `91${phone}`)![0].templateVariables[0];
    const results = await Promise.all(phones.map((phone) => call(signIn, { phone, code: codeFor(phone) })));
    expect(results.map((r) => r.body.userId)).toEqual(phones.map((_, i) => `m${i}`));
  });

  it("is limited per number, and so are the tries", async () => {
    m.store.state.limitsOff = false;
    expect((await call(sendCode, { phone: PHONE })).status).toBe(200);
    expect((await call(sendCode, { phone: PHONE })).status).toBe(429);
    const wrong = whatsappCode() === "111111" ? "222222" : "111111";
    const tries = [];
    for (let i = 0; i < 7; i++) tries.push((await call(signIn, { phone: PHONE, code: wrong })).status);
    expect(tries).toEqual([401, 401, 401, 401, 401, 401, 429]);
  });

  it("is honest when it could not be saved or delivered", async () => {
    m.whatsapp.mockResolvedValue({ success: true, delivered: false });
    const undelivered = await call(sendCode, { phone: PHONE });
    expect(undelivered.status).toBe(502);
    expect(undelivered.body.error).toContain("choose email instead");
    m.store.state.failInsert = true;
    expect((await call(sendCode, { phone: PHONE })).status).toBe(502);
  });

  it("is sent to Indian mobile numbers only", async () => {
    for (const phone of ["12345", "+44 98765 43210", "1234567890"]) expect((await call(sendCode, { phone })).status).toBe(422);
    expect(m.whatsapp).not.toHaveBeenCalled();
  });
});

describe("which account a code opens", () => {
  it("opens the account on which the number was confirmed", async () => {
    m.store.state.accounts = [
      { id: "typed", email: "typed@example.com", phone: PHONE },
      { id: "owner", email: "owner@example.com", phone: PHONE, verified: true },
    ];
    await call(sendCode, { phone: PHONE });
    const result = await call(signIn, { phone: PHONE, code: whatsappCode() });
    expect(result.body).toMatchObject({ ok: true, userId: "owner", needsEmailPrompt: false, isNewUser: false });
    expect(m.sessions).toEqual(["token-for-owner@example.com"]);
    expect(m.verifiedNotice).not.toHaveBeenCalled();
  });

  it("never opens an account on which the number was only typed", async () => {
    m.store.state.accounts = [{ id: "typed", email: "typed@example.com", phone: PHONE }];
    await call(sendCode, { phone: PHONE });
    const result = await call(signIn, { phone: PHONE, code: whatsappCode() });
    expect(result.body).toMatchObject({ ok: true, needsEmailPrompt: true, isNewUser: true });
    expect(result.body.userId).not.toBe("typed");
    expect(m.sessions).toEqual([`token-for-${PLACEHOLDER}`]);
  });

  it("sends an emailed code only to the account's own address, whatever the caller asks for", async () => {
    m.store.state.accounts = [{ id: "owner", email: "owner@example.com", name: "Owner Name", phone: PHONE }];
    await call(sendCode, { phone: PHONE, channel: "email", email: "attacker@example.com" });
    expect(m.codeEmail.mock.calls.map((c) => c[0].email)).toEqual(["owner@example.com"]);
    expect(m.whatsapp).not.toHaveBeenCalled();
    expect((await call(signIn, { phone: PHONE, code: emailedCode() })).body.userId).toBe("owner");
    // Reading an inbox says nothing about the phone.
    expect(account("owner")!.verified).toBeFalsy();
  });

  it("answers the same for a number nobody uses, and sends nothing", async () => {
    m.store.state.accounts = [{ id: "owner", email: "owner@example.com", phone: PHONE }];
    const known = await call(sendCode, { phone: PHONE, channel: "email" });
    const unknown = await call(sendCode, { phone: "9123456780", channel: "email" });
    expect({ ...unknown.body, phone: "" }).toEqual({ ...known.body, phone: "" });
    expect(m.codeEmail).toHaveBeenCalledTimes(1);
  });

  it("makes a stranger's password useless when the owner of an unconfirmed address signs in", async () => {
    m.store.state.accounts = [{ id: "owner", email: "owner@example.com", phone: PHONE, confirmed: false, password: "chosen-by-a-stranger" }];
    await call(sendCode, { phone: PHONE, channel: "email" });
    expect((await call(signIn, { phone: PHONE, code: emailedCode() })).status).toBe(200);
    expect(account("owner")).toMatchObject({ confirmed: true });
    expect(account("owner")!.password).not.toBe("chosen-by-a-stranger");
  });

  it("lets only administrators in during maintenance", async () => {
    m.maintenance = true;
    m.store.state.accounts = [
      { id: "admin", email: "admin@example.com", phone: PHONE, verified: true },
      { id: "member", email: "member@example.com", phone: "9123456780", verified: true },
    ];
    m.store.state.admins = ["admin"];
    await call(sendCode, { phone: PHONE });
    expect((await call(signIn, { phone: PHONE, code: whatsappCode() })).status).toBe(200);
    await call(sendCode, { phone: "9123456780" });
    expect((await call(signIn, { phone: "9123456780", code: whatsappCode() })).status).toBe(403);
  });
});

describe("adding or changing the email address", () => {
  const phoneOnly = { id: "phone", email: PLACEHOLDER, phone: PHONE, verified: true };

  it("needs a signed-in member and the code from that inbox", async () => {
    expect((await call(sendEmailCode, { email: "new@example.com" })).status).toBe(401);
    expect((await call(linkEmail, { email: "new@example.com", code: "123456" })).status).toBe(401);
    m.store.state.accounts = [{ id: "a", email: "old@example.com" }, { id: "admin", email: "admin@example.com" }];
    m.signedInAs = { id: "a", email: "old@example.com" };
    await call(sendEmailCode, { email: "admin@example.com" });
    const wrong = emailedCode() === "111111" ? "222222" : "111111";
    expect((await call(linkEmail, { email: "admin@example.com", code: wrong })).status).toBe(401);
    expect((await call(linkEmail, { email: "admin@example.com" })).status).toBe(422);
    expect(m.sessions).toEqual([]);
    expect(account("a")!.email).toBe("old@example.com");
  });

  it("does not accept a code for another address or another member", async () => {
    m.store.state.accounts = [{ id: "a", email: "old@example.com" }, { id: "b", email: "b@example.com" }];
    m.signedInAs = { id: "a", email: "old@example.com" };
    await call(sendEmailCode, { email: "mine@example.com" });
    expect((await call(linkEmail, { email: "victim@example.com", code: emailedCode() })).status).toBe(401);
    m.signedInAs = { id: "b", email: "b@example.com" };
    expect((await call(linkEmail, { email: "mine@example.com", code: emailedCode() })).status).toBe(401);
  });

  it("changes the address and tells the old one", async () => {
    m.store.state.accounts = [{ id: "a", email: "old@example.com" }];
    m.signedInAs = { id: "a", email: "old@example.com" };
    expect((await call(sendEmailCode, { email: " New@Example.com " })).body).toEqual({ ok: true, email: "new@example.com" });
    const result = await call(linkEmail, { email: "new@example.com", code: emailedCode() });
    expect(result.body).toMatchObject({ ok: true, email: "new@example.com", joined: false, signedIn: true });
    expect(account("a")!.email).toBe("new@example.com");
    expect(m.changedNotice.mock.calls[0][0]).toMatchObject({ previousEmail: "old@example.com", newEmail: "new@example.com" });
    expect(m.sessions).toEqual(["token-for-new@example.com"]);
  });

  it("takes a member who signed in by phone to the account they already have", async () => {
    m.store.state.accounts = [phoneOnly, { id: "member", email: "member@example.com" }];
    m.signedInAs = { id: "phone", email: PLACEHOLDER };
    await call(sendEmailCode, { email: "member@example.com" });
    const result = await call(linkEmail, { email: "member@example.com", code: emailedCode() });
    expect(result.body).toMatchObject({ ok: true, joined: true, signedIn: true });
    expect(m.store.state.joins).toEqual([{ from: "phone", to: "member" }]);
    expect(account("member")).toMatchObject({ phone: PHONE, verified: true });
    expect(m.changedNotice).not.toHaveBeenCalled();
  });

  it("never merges a full account into another one", async () => {
    m.store.state.accounts = [{ id: "a", email: "a@example.com" }, { id: "b", email: "b@example.com" }];
    m.signedInAs = { id: "a", email: "a@example.com" };
    await call(sendEmailCode, { email: "b@example.com" });
    expect((await call(linkEmail, { email: "b@example.com", code: emailedCode() })).status).toBe(409);
    expect(m.store.state.joins).toEqual([]);
    expect(m.sessions).toEqual([]);
    expect(m.store.state.accounts.map((a) => a.email)).toEqual(["a@example.com", "b@example.com"]);
  });

  it("hands two memberships to the team instead of losing one", async () => {
    m.store.state.accounts = [phoneOnly, { id: "member", email: "member@example.com" }];
    m.store.state.joinError = "CSC02";
    m.signedInAs = { id: "phone", email: PLACEHOLDER };
    await call(sendEmailCode, { email: "member@example.com" });
    const result = await call(linkEmail, { email: "member@example.com", code: emailedCode() });
    expect(result.status).toBe(409);
    expect(result.body.error).toContain("coimbatorestartupcommunity@gmail.com");
  });

  it("never says whether an address already has an account", async () => {
    m.store.state.accounts = [phoneOnly, { id: "member", email: "member@example.com" }];
    m.signedInAs = { id: "phone", email: PLACEHOLDER };
    const known = await call(sendEmailCode, { email: "member@example.com" });
    const unknown = await call(sendEmailCode, { email: "nobody@example.com" });
    expect([known.status, Object.keys(known.body)]).toEqual([unknown.status, Object.keys(unknown.body)]);
  });
});

describe("confirming a mobile number in the profile", () => {
  beforeEach(() => {
    m.store.state.accounts = [{ id: "a", email: "a@example.com", name: "A Member" }];
    m.signedInAs = { id: "a", email: "a@example.com" };
  });

  it("saves the number after the WhatsApp code", async () => {
    expect((await call(sendMemberCode, { phone: PHONE })).status).toBe(200);
    expect((await call(confirmMemberPhone, { phone: PHONE, code: whatsappCode() })).body).toEqual({ ok: true, phone: NUMBER });
    expect(account("a")).toMatchObject({ phone: NUMBER, verified: true });
  });

  it("does not accept a code that was read from an inbox", async () => {
    m.store.state.accounts[0].phone = PHONE;
    await call(sendCode, { phone: PHONE, channel: "email" });
    expect((await call(confirmMemberPhone, { phone: PHONE, code: emailedCode() })).status).toBe(401);
    expect(account("a")!.verified).toBeFalsy();
  });

  it("needs a signed-in member", async () => {
    m.signedInAs = null;
    expect((await call(sendMemberCode, { phone: PHONE })).status).toBe(401);
    expect((await call(confirmMemberPhone, { phone: PHONE, code: "123456" })).status).toBe(401);
  });
});
