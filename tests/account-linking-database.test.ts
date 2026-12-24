// @vitest-environment node
import { PGlite } from "@electric-sql/pglite";
import { readFileSync, readdirSync } from "node:fs";
import { afterAll, beforeAll, beforeEach, afterEach, describe, expect, it } from "vitest";

/** The rules in the migration "safe account linking", run against a real database engine with every migration applied. */
let db: PGlite;
const id = (n: number) => `d0000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const MEMBER = id(1), PHONE_ONLY = id(2), OTHER = id(3), TYPED = id(4);
const NUMBER = "919876500001";
const placeholder = `phone_${NUMBER}@login.csc.internal`;

const one = async <T>(sql: string) => (await db.query<T>(sql)).rows[0];
const claims = (user: string, email: string) => `select set_config('request.jwt.claim.sub','${user}',false), set_config('request.jwt.claims','${JSON.stringify({ sub: user, email, role: "authenticated" })}',false);`;
async function asMember(user: string, email: string, sql: string) {
  await db.exec(`${claims(user, email)} set role authenticated;`);
  try {
    return await db.exec(sql);
  } finally {
    await db.exec("reset role; select set_config('request.jwt.claim.sub','',false), set_config('request.jwt.claims','',false);").catch(() => undefined);
  }
}
/** Runs a statement that must fail and returns the error code. The savepoint keeps the test's transaction usable. */
async function codeOf(run: () => Promise<unknown>): Promise<string> {
  await db.exec("savepoint attempt");
  try {
    await run();
  } catch (error) {
    await db.exec("rollback to savepoint attempt; reset role; select set_config('request.jwt.claim.sub','',false), set_config('request.jwt.claims','',false);");
    return (error as { code?: string }).code ?? "unknown";
  }
  return "no error";
}

beforeAll(async () => {
  db = new PGlite();
  await db.exec(`create role anon; create role authenticated; create role service_role bypassrls;
    create schema auth; create table auth.users(id uuid primary key, email text, raw_user_meta_data jsonb default '{}', email_confirmed_at timestamptz, last_sign_in_at timestamptz, created_at timestamptz default now(), deleted_at timestamptz);
    create table auth.sessions(id uuid primary key, user_id uuid not null, not_after timestamptz);
    create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
    create function auth.jwt() returns jsonb language sql stable as $$select coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb$$;
    create schema storage;
    create table storage.buckets(id text primary key, name text not null, public boolean not null default false, file_size_limit bigint, allowed_mime_types text[]);
    create table storage.objects(id uuid primary key default gen_random_uuid(), bucket_id text not null, name text not null);
    create function storage.foldername(name text) returns text[] language sql immutable as $$select string_to_array(name,'/')$$;
    alter table storage.objects enable row level security;
    grant usage on schema auth to anon,authenticated; grant execute on function auth.uid() to anon,authenticated; grant execute on function auth.jwt() to anon,authenticated;
    grant usage on schema storage to anon,authenticated; grant execute on function storage.foldername(text) to anon,authenticated;
  `);
  for (const file of readdirSync("supabase/migrations").filter((f) => f.endsWith(".sql")).sort()) {
    await db.exec(readFileSync(`supabase/migrations/${file}`, "utf8"));
  }
}, 60_000);
afterAll(async () => { await db?.close(); });

beforeEach(async () => {
  await db.exec("begin");
  await db.exec(`insert into auth.users(id,email,email_confirmed_at) values
    ('${MEMBER}','member@example.test',now()),('${PHONE_ONLY}','${placeholder}',now()),
    ('${OTHER}','other@example.test',now()),('${TYPED}','typed@example.test',now());`);
});
afterEach(async () => { await db.exec("rollback"); });

const confirm = (account: string, phone: string) => db.exec(`select public.csc_confirm_phone('${account}','${phone}')`);
const accounts = async (phone: string) =>
  (await db.query<{ account_id: string; verified: boolean; phone_only: boolean }>(`select account_id, verified, phone_only from public.csc_accounts_for_phone('${phone}')`)).rows;
const profile = (user: string) => one<{ whatsapp: string | null; consent: Record<string, unknown>; email: string }>(`select whatsapp, consent, email from public.profiles where id='${user}'`);

describe("finding the account for a phone number", () => {
  it("matches the same number in every spelling, but never a foreign number with the same ending", async () => {
    await confirm(MEMBER, "98765 00001");
    for (const spelling of ["9876500001", "09876500001", "+91 98765 00001", "91-98765-00001"]) {
      expect((await accounts(spelling)).map((a) => a.account_id)).toEqual([MEMBER]);
    }
    expect(await accounts("+44 98765 00001")).toEqual([]);
    expect(await accounts("00001")).toEqual([]);
  });

  it("puts the account that confirmed the number before one that only typed it, and leaves out rejected claims", async () => {
    await db.exec(`update public.profiles set whatsapp='9876500001' where id='${TYPED}'`);
    await db.exec(`insert into public.membership_claims(user_id,full_name,linked_account_email,applicant_type,whatsapp,designation,declaration_accurate,status)
      values ('${OTHER}','Rejected Person','other@example.test','new_applicant','9876500001','startup_founder',true,'rejected')`);
    await confirm(PHONE_ONLY, NUMBER);
    const found = await accounts(NUMBER);
    expect(found).toEqual([
      { account_id: PHONE_ONLY, verified: true, phone_only: true },
      { account_id: TYPED, verified: false, phone_only: false },
    ]);
  });
});

describe("joining a phone account to an email account", () => {
  it("moves the confirmed number and removes the empty account", async () => {
    await confirm(PHONE_ONLY, NUMBER);
    await db.exec(`select public.csc_join_phone_account('${PHONE_ONLY}','${MEMBER}')`);
    const joined = await profile(MEMBER);
    expect(joined.whatsapp).toBe(NUMBER);
    expect(joined.consent.phone_verified).toBe(true);
    expect(joined.email).toBe("member@example.test");
    expect(await one<{ n: number }>(`select count(*)::int as n from auth.users where id='${PHONE_ONLY}'`)).toEqual({ n: 0 });
  });

  it("never merges a real account into another one", async () => {
    expect(await codeOf(() => db.exec(`select public.csc_join_phone_account('${OTHER}','${MEMBER}')`))).toBe("42501");
    expect(await codeOf(() => db.exec(`select public.csc_join_phone_account('${PHONE_ONLY}','${PHONE_ONLY}')`))).toBe("22023");
  });

  it("does not choose between two memberships", async () => {
    await db.exec(`update public.memberships set status='active' where user_id in ('${PHONE_ONLY}','${MEMBER}')`);
    expect(await codeOf(() => db.exec(`select public.csc_join_phone_account('${PHONE_ONLY}','${MEMBER}')`))).toBe("CSC02");
  });

  it("refuses an account with an administrator role", async () => {
    await db.exec(`insert into public.admin_roles(user_id,role) values ('${PHONE_ONLY}','event_manager')`);
    expect(await codeOf(() => db.exec(`select public.csc_join_phone_account('${PHONE_ONLY}','${MEMBER}')`))).toBe("42501");
  });
});

describe("confirming a number", () => {
  it("joins the waiting phone account and takes the number off a profile that only typed it", async () => {
    await confirm(PHONE_ONLY, NUMBER);
    await db.exec(`update public.profiles set whatsapp='9876500001' where id='${TYPED}'`);
    await confirm(MEMBER, NUMBER);
    expect((await accounts(NUMBER)).map((a) => a.account_id)).toEqual([MEMBER]);
    expect((await profile(TYPED)).whatsapp).toBeNull();
  });

  it("does not let an account without an email address take a typed number away from a member", async () => {
    await db.exec(`update public.profiles set whatsapp='9876500001' where id='${TYPED}'`);
    await confirm(PHONE_ONLY, NUMBER);
    expect((await profile(TYPED)).whatsapp).toBe("9876500001");
  });

  it("clears the mark when the member changes the number, and keeps it when only the spelling changes", async () => {
    await confirm(MEMBER, NUMBER);
    await asMember(MEMBER, "member@example.test", `update public.profiles set whatsapp='+91 98765 00001' where id='${MEMBER}'`);
    expect((await profile(MEMBER)).consent.phone_verified).toBe(true);
    await asMember(MEMBER, "member@example.test", `update public.profiles set whatsapp='9876599999' where id='${MEMBER}'`);
    expect((await profile(MEMBER)).consent.phone_verified).toBeUndefined();
  });
});

describe("what members and visitors cannot do", () => {
  it("does not let them call the account functions", async () => {
    for (const call of [
      `select public.csc_confirm_phone('${MEMBER}','${NUMBER}')`,
      `select public.csc_join_phone_account('${PHONE_ONLY}','${MEMBER}')`,
      `select * from public.csc_accounts_for_phone('${NUMBER}')`,
      `select public.csc_account_id_by_email('other@example.test')`,
    ]) {
      expect(await codeOf(() => asMember(MEMBER, "member@example.test", call))).toBe("42501");
    }
  });

  it("accepts a membership claim only with the member's own sign-in address", async () => {
    const claim = (email: string) => `insert into public.membership_claims(user_id,full_name,linked_account_email,applicant_type,whatsapp,designation,declaration_accurate)
      values ('${MEMBER}','A Member','${email}','new_applicant','9876500001','startup_founder',true)`;
    expect(await codeOf(() => asMember(MEMBER, "member@example.test", claim("other@example.test")))).toBe("42501");
    await asMember(MEMBER, "member@example.test", claim("Member@Example.test"));
    expect(await one<{ n: number }>(`select count(*)::int as n from public.membership_claims where user_id='${MEMBER}'`)).toEqual({ n: 1 });
  });
});

describe("email addresses", () => {
  it("copies a changed sign-in address to the profile and the claim", async () => {
    await db.exec(`insert into public.membership_claims(user_id,full_name,linked_account_email,applicant_type,whatsapp,designation,declaration_accurate)
      values ('${MEMBER}','A Member','member@example.test','new_applicant','9876500001','startup_founder',true)`);
    await db.exec(`update auth.users set email='new@example.test' where id='${MEMBER}'`);
    expect((await profile(MEMBER)).email).toBe("new@example.test");
    expect(await one(`select linked_account_email from public.membership_claims where user_id='${MEMBER}'`)).toEqual({ linked_account_email: "new@example.test" });
    expect(await one(`select public.csc_account_id_by_email(' NEW@example.test ') as id`)).toEqual({ id: MEMBER });
  });

  it("queues no email for an account that has no address yet", async () => {
    const queued = () => one<{ n: number }>("select count(*)::int as n from public.notifications where template_key='linking_test'");
    await db.exec(`select private.enqueue_email('linking_test','profile','${PHONE_ONLY}','${PHONE_ONLY}',null,'{}'::jsonb)`);
    expect(await queued()).toEqual({ n: 0 });
    await db.exec(`select private.enqueue_email('linking_test','profile','${MEMBER}','${MEMBER}',null,'{}'::jsonb)`);
    expect(await queued()).toEqual({ n: 1 });
  });
});
