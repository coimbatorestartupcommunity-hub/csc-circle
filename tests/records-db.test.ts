// @vitest-environment node
import { PGlite } from "@electric-sql/pglite";
import { readFileSync, readdirSync } from "node:fs";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";

/** Records that must never get lost: member numbers, events with payments and signed agreements. Real database engine, all migrations. */
let db: PGlite;
const EVENT = "e0000000-0000-4000-8000-000000000001";
const AGREEMENT = "a0000000-0000-4000-8000-000000000001";
const SEAL = (letter: string) => letter.repeat(64);
const one = async <T,>(sql: string, params: unknown[] = []) => (await db.query<T>(sql, params)).rows[0];
const count = async (table: string) => Number((await one<{ n: string }>(`select count(*) n from ${table}`)).n);

async function messageOf(run: () => Promise<unknown>): Promise<string> {
  await db.exec("savepoint attempt");
  try {
    await run();
  } catch (error) {
    await db.exec("rollback to savepoint attempt");
    return (error as Error).message;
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
beforeEach(async () => { await db.exec("begin"); });
afterEach(async () => { await db.exec("rollback"); });

describe("member numbers", () => {
  it("always follow the highest number in use", async () => {
    const next = async () => (await one<{ n: string }>("select public.next_member_number() n")).n;
    const before = await next();
    const users = ["d0000000-0000-4000-8000-00000000000a", "d0000000-0000-4000-8000-00000000000b"];
    for (const id of users) await db.exec(`insert into auth.users(id,email,email_confirmed_at) values ('${id}','${id}@example.test',now()) on conflict do nothing; insert into public.memberships(user_id) values ('${id}') on conflict (user_id) do nothing;`);
    await db.query("update public.memberships set member_number='CSC-2026-000150' where user_id=$1", [users[0]]);
    expect(before).toMatch(/^CSC-2026-\d{6}$/);
    expect(await next()).toBe("CSC-2026-000151");
    await db.query("update public.memberships set member_number=$2 where user_id=$1", [users[1], await next()]);
    expect(await next()).toBe("CSC-2026-000152");
  });
});

describe("deleting an event", () => {
  beforeEach(async () => {
    await db.exec(`insert into public.events(id,slug,title,category,location,starts_at,ends_at,status,admission,registration_state) values ('${EVENT}','test-event','Test Event','networking','Coimbatore',now()+interval '3 days',now()+interval '3 days 2 hours','draft','free','open')`);
  });

  it("removes the event with everything that belongs to it", async () => {
    const events = await count("public.events");
    expect((await one<{ slug: string }>("select public.csc_delete_event($1) slug", [EVENT])).slug).toBe("test-event");
    expect(await count("public.events")).toBe(events - 1);
    expect(await messageOf(() => db.query("select public.csc_delete_event($1)", [EVENT]))).toContain("event not found");
  });

  it("refuses an event with expenses and keeps it complete", async () => {
    const columns = (await db.query<{ column_name: string }>("select column_name from information_schema.columns where table_name='event_expenses' and is_nullable='NO' and column_default is null")).rows.map((r) => r.column_name);
    const values: Record<string, unknown> = { event_id: EVENT, description: "Venue", amount_paise: 10_000, incurred_on: "2026-12-19", category: "venue", paid_by: "csc" };
    expect(columns.filter((c) => !(c in values))).toEqual([]);
    const used = Object.keys(values);
    await db.query(`insert into public.event_expenses(${used.join(",")}) values (${used.map((_, i) => `$${i + 1}`).join(",")})`, Object.values(values));
    expect(await messageOf(() => db.query("select public.csc_delete_event($1)", [EVENT]))).toContain("event has payments");
    expect(await one("select 1 ok from public.events where id=$1", [EVENT])).toBeTruthy();
  });
});

describe("signed agreements", () => {
  const amend = (amended: unknown, amendment: unknown) => db.query("select public.csc_amend_agreement($1,$2::jsonb,$3::jsonb)", [AGREEMENT, JSON.stringify(amended), JSON.stringify(amendment)]);
  const read = () => one<Record<string, never> & { title: string; document_hash: string; signed_name: string; amendments: { number: number; changes: string[]; previous: { title: string; document_hash: string; sections: unknown } }[] }>("select * from public.digital_agreements where id=$1", [AGREEMENT]);
  const first = [{ heading: "1. Terms", clauses: ["1.1 The first text."] }];
  const second = [{ heading: "1. Terms", clauses: ["1.1 The second text."] }];
  const why = { amended_at: "2026-12-24T12:00:00Z", confirmed_by: "Test Person", changes: ["Clause 1.1 was corrected."] };

  beforeEach(async () => {
    await db.query(
      `insert into public.digital_agreements(id,reference_code,agreement_type,title,recipient_name,recipient_email,effective_date,duration_label,sections,csc_signatory_name,csc_signatory_role,signing_token,status,document_hash)
       values ($1,'CSC-AGR-TEST','custom','First title','Asha Rao','asha@example.test','2026-12-01','12 Months',$2::jsonb,'K. N. Reyash','Founder & President',$3,'sent',$4)`,
      [AGREEMENT, JSON.stringify(first), "t".repeat(64), SEAL("a")],
    );
  });
  const sign = () => db.query("update public.digital_agreements set status='signed', signed_name='Asha Rao', signed_at=now(), document_hash=$2 where id=$1", [AGREEMENT, SEAL("b")]);

  it("can be corrected freely before the signature", async () => {
    await amend({ title: "Second title", sections: second, document_hash: SEAL("c") }, {});
    expect(await read()).toMatchObject({ title: "Second title", amendments: [] });
  });

  it("cannot be deleted or changed silently after the signature", async () => {
    await sign();
    expect(await messageOf(() => db.query("delete from public.digital_agreements where id=$1", [AGREEMENT]))).toContain("cannot be deleted");
    expect(await messageOf(() => db.query("update public.digital_agreements set title='Other' where id=$1", [AGREEMENT]))).toContain("cannot be changed");
    expect(await messageOf(() => db.query("update public.digital_agreements set signed_name='Other' where id=$1", [AGREEMENT]))).toContain("cannot be changed");
  });

  it("keep the signed text and its seal when they are amended", async () => {
    await sign();
    expect(await messageOf(() => amend({ sections: second, document_hash: SEAL("c") }, {}))).toContain("amendment details missing");
    expect(await messageOf(() => amend({ signed_name: "Other", document_hash: SEAL("c") }, why))).toContain("unknown field");
    expect(await messageOf(() => amend({ sections: second }, why))).toContain("incomplete text");
    await amend({ title: "Second title", sections: second, document_hash: SEAL("c") }, why);
    const row = await read();
    expect(row).toMatchObject({ title: "Second title", document_hash: SEAL("c"), signed_name: "Asha Rao" });
    expect(row.amendments).toHaveLength(1);
    expect(row.amendments[0]).toMatchObject({ number: 1, changes: why.changes, previous: { title: "First title", document_hash: SEAL("b"), sections: first } });
    expect(await messageOf(() => db.query("update public.digital_agreements set title='Other' where id=$1", [AGREEMENT]))).toContain("cannot be changed");
  });
});
