// @vitest-environment node
import { PGlite } from "@electric-sql/pglite";
import { readFileSync, readdirSync } from "node:fs";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";

/** WhatsApp support requests, run against a real database engine with every migration applied. */
let db: PGlite;
const MEMBER = "d0000000-0000-4000-8000-000000000001";
const NUMBER = "919876500001";
const HIDDEN = "IN.8246503aBc";

type Row = { id: string; status: string; user_id: string | null; summary: string; conversation_history: { from: string; text: string; by?: string; message?: string }[] };
const requests = async (phone: string) => (await db.query<Row>("select id, status, user_id, summary, conversation_history from public.csc_agent_support_tickets where sender_phone = $1 order by created_at", [phone])).rows;
const save = async (phone: string, text: string | null = null) =>
  (await db.query<{ id: string }>("select public.csc_save_support_message($1, $2) as id", [phone, text])).rows[0].id;
async function codeOf(run: () => Promise<unknown>): Promise<string> {
  await db.exec("savepoint attempt");
  try {
    await run();
  } catch (error) {
    await db.exec("rollback to savepoint attempt; reset role;");
    return (error as { code?: string }).code ?? "unknown";
  }
  await db.exec("reset role");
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
  await db.exec(`insert into auth.users(id,email,email_confirmed_at) values ('${MEMBER}','member@example.test',now()); select public.csc_confirm_phone('${MEMBER}','${NUMBER}');`);
});
afterEach(async () => { await db.exec("rollback"); });

describe("support requests from WhatsApp", () => {
  it("keeps everything a person writes in one open request, and knows the member's account", async () => {
    const id = await save(NUMBER);
    expect(await save(NUMBER, "  My ticket has not arrived.  ")).toBe(id);
    expect(await save(NUMBER, "The order was yesterday.")).toBe(id);
    const [request, ...others] = await requests(NUMBER);
    expect(others).toEqual([]);
    expect(request).toMatchObject({ status: "open", user_id: MEMBER, summary: "My ticket has not arrived." });
    expect(request.conversation_history.map((m) => [m.from, m.text])).toEqual([["person", "My ticket has not arrived."], ["person", "The order was yesterday."]]);
  });

  it("opens a new request after the last one was marked as done", async () => {
    const first = await save(NUMBER, "First question");
    await db.query("update public.csc_agent_support_tickets set status = 'resolved' where id = $1", [first]);
    expect(await save(NUMBER, "Second question")).not.toBe(first);
    expect((await requests(NUMBER)).map((r) => r.status).sort()).toEqual(["open", "resolved"]);
    // Two open requests for one person would split the conversation.
    expect(await codeOf(() => db.query("update public.csc_agent_support_tickets set status = 'open' where id = $1", [first]))).toBe("23505");
  });

  it("accepts a person who hides the number, and refuses an empty sender", async () => {
    await save(HIDDEN, "Hello");
    expect((await requests(HIDDEN))[0]).toMatchObject({ status: "open", user_id: null });
    expect(await codeOf(() => save("  ", "Hello"))).toBe("22023");
  });

  it("adds the team's answer, and says when the request is gone", async () => {
    const id = await save(NUMBER, "Where is the venue?");
    const answer = (request: string) => db.query<{ ok: boolean }>("select public.csc_save_support_reply($1, 'Living Room, Coimbatore', 'Sample Admin', $2) as ok", [request, MEMBER]);
    expect((await answer(id)).rows[0].ok).toBe(true);
    expect((await requests(NUMBER))[0].conversation_history.at(-1)).toMatchObject({ from: "team", text: "Living Room, Coimbatore", by: "Sample Admin", message: MEMBER });
    await db.query("delete from public.csc_agent_support_tickets where id = $1", [id]);
    expect((await answer(id)).rows[0].ok).toBe(false);
  });

  it("is closed to visitors and signed-in members", async () => {
    await save(NUMBER, "Private");
    for (const role of ["anon", "authenticated"]) {
      expect(await codeOf(() => db.exec(`set role ${role}; select public.csc_save_support_message('${NUMBER}', 'x')`)), role).toBe("42501");
      expect(await codeOf(() => db.exec(`set role ${role}; select public.csc_save_support_reply('${MEMBER}', 'x', 'y')`)), role).toBe("42501");
      expect(await codeOf(() => db.exec(`set role ${role}; select public.submit_contact_inquiry('A','+919876500002','919876500002@c.us','Hello',true)`)), role).toBe("42501");
    }
  });

  it("opens new functions to nobody by default", async () => {
    await db.exec("create function public.zz_new_function() returns int language sql as 'select 1'");
    for (const role of ["anon", "authenticated"]) expect(await codeOf(() => db.exec(`set role ${role}; select public.zz_new_function()`)), role).toBe("42501");
  });
});
