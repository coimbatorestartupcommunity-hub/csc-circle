// @vitest-environment node
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

const OWNER = "11111111-1111-4111-8111-111111111111";
const HELPER = "22222222-2222-4222-8222-222222222222";
const NOBODY = "33333333-3333-4333-8333-333333333333";
const migration = (name: string) => readFileSync(`supabase/migrations/${name}.sql`, "utf8");
const CONTENT = ["resources", "opportunities", "community_updates", "collaborations", "collaboration_organizations"];

let db: PGlite;
const as = (user: string) => db.exec(`select set_config('test.user', '${user}', false)`);
const may = async (permission: string) => (await db.query<{ ok: boolean }>("select private.has_permission($1) ok", [permission])).rows[0].ok;
const code = (run: Promise<unknown>) => run.then(() => "ok", (error: { code?: string }) => error.code);

beforeAll(async () => {
  db = new PGlite();
  await db.exec(`
    create role anon; create role authenticated; create role service_role bypassrls;
    create schema auth; create schema private; create schema storage;
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.user', true), '')::uuid $$;
    create function private.account_allowed() returns boolean language sql stable as $$ select true $$;
    create table public.admin_roles (id uuid primary key default gen_random_uuid(), user_id uuid not null, role text not null constraint admin_roles_role_check check (role <> ''), created_at timestamptz default now(), unique (user_id, role));
    create table public.admin_role_invitations (id uuid primary key default gen_random_uuid(), role text constraint admin_role_invitations_role_check check (role <> ''));
    create table public.audit_logs (id uuid primary key default gen_random_uuid(), action text, actor_id uuid, actor_role text, target_type text, target_id text, before jsonb, after jsonb, correlation_id text, created_at timestamptz default now());
    create table public.notifications (id uuid primary key, status text, last_error text, attempts int, available_at timestamptz, lease_id uuid, locked_until timestamptz);
    create table public.notification_deliveries (notification_id uuid, status text);
    create policy notif_admin_read on public.notifications for select using (false);
    create policy notification_delivery_admin_read on public.notification_deliveries for select using (false);
    create table storage.objects (bucket_id text);
    grant usage on schema auth, private, storage to authenticated;
    ${CONTENT.map((table) => `create table public.${table} (id int); alter table public.${table} enable row level security; grant select, delete on public.${table} to authenticated; insert into public.${table} values (1);`).join("\n")}
  `);
  await db.exec(migration("20261224200000_admin_role"));
  for (const table of CONTENT) await db.exec(`create policy manage on public.${table} for all to authenticated using (private.has_permission('content.manage'))`);
  await db.exec(migration("20261224210000_reserved_rules"));
}, 60_000);

afterAll(async () => db?.close());

beforeEach(async () => {
  await db.exec(`truncate public.admin_roles, public.audit_logs; insert into public.admin_roles(user_id, role) values ('${OWNER}','super_admin'), ('${HELPER}','event_manager');`);
});

describe("administrator roles in the database", () => {
  it("the owner changes a role in one step, and it is recorded", async () => {
    await as(OWNER);
    await db.query("select public.csc_set_admin_role($1, 'admin')", [HELPER]);
    expect((await db.query("select role from public.admin_roles where user_id = $1", [HELPER])).rows).toEqual([{ role: "admin" }]);
    expect((await db.query("select action, actor_id, before, after from public.audit_logs")).rows).toEqual([{ action: "admin.role.changed", actor_id: OWNER, before: { roles: ["event_manager"] }, after: { role: "admin" } }]);
  });

  it("full access can neither be given, nor taken, nor exist twice", async () => {
    await as(OWNER);
    expect(await code(db.query("select public.csc_set_admin_role($1, 'super_admin')", [HELPER]))).toBe("22023");
    expect(await code(db.query("select public.csc_set_admin_role($1, 'admin')", [OWNER]))).toBe("23514");
    expect(await code(db.query("select public.csc_revoke_admin_role($1, 'super_admin')", [OWNER]))).toBe("23514");
    expect(await code(db.query("insert into public.admin_roles(user_id, role) values ($1, 'super_admin')", [HELPER]))).toBe("23505");
  });

  it("a normal administrator does the daily work, and nothing that is reserved", async () => {
    await db.exec(`update public.admin_roles set role = 'admin' where user_id = '${HELPER}'`);
    await as(HELPER);
    for (const permission of ["members.read", "events.publish", "payments.verify", "content.manage", "audit.read", "settings.read"]) expect(await may(permission), permission).toBe(true);
    for (const permission of ["data.export", "agreements.manage", "finance.close", "records.delete", "settings.manage", "roles.manage"]) expect(await may(permission), permission).toBe(false);
    expect(await code(db.query("select public.csc_set_admin_role($1, 'admin')", [HELPER]))).toBe("42501");
    expect(await code(db.query("select public.csc_revoke_admin_role($1, 'admin')", [HELPER]))).toBe("42501");
  });

  it("nobody without a role may do anything", async () => {
    await as(NOBODY);
    expect(await may("members.read")).toBe(false);
    expect(await code(db.query("select public.csc_set_admin_role($1, 'admin')", [NOBODY]))).toBe("42501");
  });

  it("a direct request cannot delete website content for good, except from the owner", async () => {
    await db.exec(`update public.admin_roles set role = 'admin' where user_id = '${HELPER}'`);
    const remaining = async (user: string, table: string) => {
      await as(user);
      await db.exec("set role authenticated");
      await db.exec(`delete from public.${table}`);
      await db.exec("reset role");
      return (await db.query<{ n: number }>(`select count(*)::int n from public.${table}`)).rows[0].n;
    };
    for (const table of CONTENT) {
      expect(await remaining(HELPER, table), table).toBe(1);
      expect(await remaining(OWNER, table), table).toBe(0);
    }
  });
});
