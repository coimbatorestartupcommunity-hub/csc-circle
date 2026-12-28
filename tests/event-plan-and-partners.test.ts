// @vitest-environment node
import { PDFDocument } from "pdf-lib";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createTestDatabase } from "./helpers/database";
import { fakeAdmin, type Tables } from "./helpers/fake-admin";
import { rolePermissions, type AdminRole, type Permission } from "@/lib/admin/permissions";

const m = vi.hoisted(() => ({ role: "super_admin" as string | null, activity: vi.fn(), tags: vi.fn(), paths: vi.fn() }));
const db: Tables = {};
const failing = new Set<string>();
vi.mock("next/cache", () => ({ cacheLife: () => undefined, cacheTag: () => undefined, revalidateTag: m.tags, revalidatePath: m.paths }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => fakeAdmin(db, { failing, unique: { partner_contacts: "name" }, defaults: { event_plans: () => ({ id: crypto.randomUUID(), called: false, date_ok: false, hall_ok: false, sponsor_ok: false }), partner_contacts: () => ({ id: crypto.randomUUID() }) } }) }));
vi.mock("@/lib/admin/gate", () => ({
  getAdminContext: async () => (m.role ? { mode: "live", userId: `user-${m.role}`, roles: [m.role], permissions: new Set(rolePermissions[m.role as AdminRole]) } : { mode: "denied", permissions: new Set() }),
  can: (context: { permissions: Set<Permission> }, permission: Permission) => context.permissions.has(permission),
}));
vi.mock("@/lib/admin/reserved-access", async () => ({
  recordActivity: m.activity,
  reservedAccess: async (permission: Permission) => (m.role && rolePermissions[m.role as AdminRole].includes(permission) ? { admin: { userId: "owner" }, refusal: null } : { admin: null, refusal: Response.json({ error: "reserved" }, { status: 403 }) }),
}));

import { POST as planPost } from "@/app/api/admin/event-calendar/route";
import { GET as planPdf } from "@/app/api/admin/event-calendar/export/route";
import { POST as partnerPost } from "@/app/api/admin/partners/route";
import { GET as partnerPdf } from "@/app/api/admin/partners/export/route";
import { byMonth, readPlanForm } from "@/lib/event-plan/rules";
import { confirmedDates, listPlans } from "@/lib/event-plan/store";
import { readPartnerForm } from "@/lib/partners/rules";
import { addPartnerFromProposal, listPartners } from "@/lib/partners/store";
import { TEAM_ADDRESSES } from "@/lib/team/addresses";

const plan = (more: object = {}) => ({ online: false, title: "Founders Meet Erode", start: "2027-08-21T10:00", minutes: 180, place: "Erode", partner: "", seats: 60, price: 299, sponsorGoal: 15000, lead: null, state: "idea", notes: "", eventId: null, ...more });
const contact = (more: object = {}) => ({ name: "Sample Community", kind: "community", place: "Salem", about: "", email: "", phone: "", link: "", instagram: "", priority: false, responsible: null, state: "new", nextStep: "", nextStepOn: null, ...more });
const send = async (post: (request: Request) => Promise<Response>, body: object) => {
  const response = await post(new Request("https://csc.test/api", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }));
  return { status: response.status, body: (await response.json()) as { id: string; error: string } };
};
const addPlan = async (more: object = {}) => (await send(planPost, { action: "save", form: plan(more) })).body.id;

beforeEach(() => {
  vi.clearAllMocks();
  m.role = "super_admin";
  failing.clear();
  db.event_plans = [];
  db.partner_contacts = [];
});

describe("the calendar of the year", () => {
  it("keeps the time as Indian time and the money in paise", async () => {
    await addPlan();
    expect((await listPlans())[0]).toMatchObject({ startsAt: "2027-08-21T04:30:00.000Z", endsAt: "2027-08-21T07:30:00.000Z", pricePaise: 29900, sponsorGoalPaise: 1500000, eventSlug: null });
    expect(byMonth(await listPlans())[0].month).toBe("August 2027");
  });
  it("says what is missing, and accepts only people of the team", () => {
    expect(readPlanForm(plan({ title: "" })).error).toMatch(/title/);
    expect(readPlanForm(plan({ start: "" })).error).toMatch(/date/);
    expect(readPlanForm(plan({ lead: "someone@example.com" })).error).toMatch(/team/);
    expect(readPlanForm(plan({ lead: TEAM_ADDRESSES[0].email, price: null })).values).toMatchObject({ lead: TEAM_ADDRESSES[0].email, pricePaise: null });
  });
  it("shows visitors only confirmed dates in the future without their own page, and nothing internal", async () => {
    await addPlan();
    await addPlan({ title: "Founders Meet Salem", state: "confirmed", partner: "Secret partner", notes: "Secret note" });
    await addPlan({ title: "Long ago", state: "confirmed", start: "2026-01-10T10:00" });
    db.event_plans.push({ ...db.event_plans[1], id: "x", title: "Has a page", event_id: "e1", event: { slug: "has-a-page", status: "published" } });
    const dates = await confirmedDates();
    expect(dates.map((date) => date.title)).toEqual(["Founders Meet Salem"]);
    expect(JSON.stringify(dates)).not.toMatch(/Secret|29900|1500000/);
    expect(m.paths).toHaveBeenCalledWith("/events");
  });
  it("lets the event manager plan and confirm, and other roles only read", async () => {
    m.role = "event_manager";
    const id = await addPlan({ state: "confirmed" });
    expect(m.activity).toHaveBeenCalledWith(expect.anything(), "event_plan.confirmed", expect.anything(), { title: "Founders Meet Erode" });
    expect((await send(planPost, { action: "tick", id, step: "hallOk", done: true })).status).toBe(200);
    expect((await listPlans())[0]).toMatchObject({ hallOk: true, called: false });
    for (const role of ["community_admin", "content_manager", "finance_reviewer", "checkin_staff", null]) {
      m.role = role;
      expect((await send(planPost, { action: "save", form: plan() })).status, String(role)).toBe(403);
    }
    expect(db.event_plans).toHaveLength(1);
  });
  it("leaves deleting and the PDF to the Super Admin", async () => {
    const id = await addPlan();
    m.role = "admin";
    expect((await send(planPost, { action: "delete", id })).status).toBe(403);
    expect((await planPdf(new Request("https://csc.test/api?year=2027"))).status).toBe(403);
    m.role = "super_admin";
    const response = await planPdf(new Request("https://csc.test/api?year=2027"));
    expect(response.headers.get("content-disposition")).toMatch(/CSC_Event_Calendar_2027_.*\.pdf/);
    expect((await PDFDocument.load(await response.arrayBuffer())).getPageCount()).toBeGreaterThan(0);
    expect((await planPdf(new Request("https://csc.test/api?year=2031"))).status).toBe(404);
    expect((await send(planPost, { action: "delete", id })).status).toBe(200);
    expect(db.event_plans).toHaveLength(0);
  });
  it("never reports a success when the database is out of reach or the event is gone", async () => {
    expect((await send(planPost, { action: "tick", id: crypto.randomUUID(), step: "called", done: true })).status).toBe(404);
    failing.add("event_plans");
    expect((await send(planPost, { action: "save", form: plan() })).status).toBe(503);
  });
});

describe("the partner contacts", () => {
  it("can be kept up to date by everybody who looks after an area, but not by volunteers at the door", async () => {
    for (const role of TEAM_ADDRESSES.map((person) => person.role)) {
      m.role = role;
      expect([201, 409], role).toContain((await send(partnerPost, { action: "save", form: contact({ name: `Added by ${role}` }) })).status);
    }
    m.role = "checkin_staff";
    expect((await send(partnerPost, { action: "save", form: contact() })).status).toBe(403);
  });
  it("puts the important ones first, changes the state, and refuses the same name twice", async () => {
    await send(partnerPost, { action: "save", form: contact({ name: "A" + "bc" }) });
    const { body } = await send(partnerPost, { action: "save", form: contact({ name: "Zebra", priority: true }) });
    expect((await listPartners()).map((one) => one.name)).toEqual(["Zebra", "Abc"]);
    expect((await send(partnerPost, { action: "state", id: body.id, state: "agreed" })).status).toBe(200);
    expect((await listPartners())[0].state).toBe("agreed");
    expect((await send(partnerPost, { action: "save", form: contact({ name: "Zebra" }) })).status).toBe(409);
  });
  it("checks links, addresses and numbers", () => {
    for (const [more, text] of [[{ link: "javascript:alert(1)" }, /https/], [{ email: "x@" }, /email/], [{ phone: "call me" }, /digits/], [{ instagram: "https://x" }, /Instagram/], [{ responsible: "a@example.com" }, /team/]] as const) expect(readPartnerForm(contact(more)).error).toMatch(text);
    expect(readPartnerForm(contact({ link: "https://example.org", phone: "0422 123 4567", instagram: "@some.name", nextStepOn: "2027-01-05" })).error).toBeNull();
  });
  it("receives every proposal from the website once, and never blocks it", async () => {
    const proposal = { organizationName: "Sample College E-Cell", category: "College, E-Cell or innovation cell", district: "Erode", reason: "A campus event\nin July", representativeName: "Priya", email: "p@example.com", phone: "+91 90000 00000 ext", website: "http://example.com" };
    await addPartnerFromProposal(proposal);
    await addPartnerFromProposal(proposal);
    expect(await listPartners()).toEqual([expect.objectContaining({ kind: "college", place: "Erode", state: "answered", priority: true, link: "", phone: "+91 90000 00000", about: "Priya (College, E-Cell or innovation cell): A campus event in July" })]);
    failing.add("partner_contacts");
    await expect(addPartnerFromProposal({ ...proposal, organizationName: "Another" })).resolves.toBeUndefined();
  });
  it("leaves deleting and the PDF to the Super Admin", async () => {
    const { body } = await send(partnerPost, { action: "save", form: contact({ about: "Tamil names such as Ravi work." }) });
    m.role = "community_admin";
    expect((await send(partnerPost, { action: "delete", id: body.id })).status).toBe(403);
    expect((await partnerPdf()).status).toBe(403);
    m.role = "super_admin";
    expect((await PDFDocument.load(await (await partnerPdf()).arrayBuffer())).getPageCount()).toBe(1);
    expect((await send(partnerPost, { action: "delete", id: body.id })).status).toBe(200);
    expect((await partnerPdf()).status).toBe(404);
  });
});

describe("the tables in the real database", () => {
  it("are closed for visitors and members, and check their own values", async () => {
    const real = await createTestDatabase();
    await real.exec("insert into public.event_plans(title,starts_at,ends_at) values ('Meet',now(),now()+interval '1 hour'); insert into public.partner_contacts(name,kind,place) values ('One','community','Salem')");
    await expect(real.exec("insert into public.event_plans(title,starts_at,ends_at) values ('Meet',now(),now())")).rejects.toThrow();
    await expect(real.exec("insert into public.partner_contacts(name,kind,place) values ('ONE','community','Erode')")).rejects.toThrow(/partner_contacts_name/);
    await expect(real.exec("insert into public.partner_contacts(name,kind,place,link) values ('Two','community','Erode','javascript:x')")).rejects.toThrow();
    for (const role of ["anon", "authenticated"]) for (const table of ["event_plans", "partner_contacts"]) {
      await real.exec(`set role ${role}`);
      await expect(real.exec(`select * from public.${table}`), `${role} ${table}`).rejects.toThrow(/permission denied/);
      await real.exec("reset role");
    }
  }, 60_000);
});
