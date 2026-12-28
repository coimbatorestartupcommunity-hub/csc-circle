-- Online meetings of the core team. Nobody reads this table through the public API: the server shows a meeting to the
-- Super Admin, who plans it, and to the signed-in administrators who are invited.
create table if not exists public.team_meetings (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(title) between 3 and 120),
  purpose text not null check (char_length(purpose) between 5 and 600),
  agenda text not null default '' check (char_length(agenda) <= 1500),
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  meet_link text check (meet_link is null or meet_link ~ '^https://meet\.google\.com/[a-z]{3}-[a-z]{4}-[a-z]{3}$'),
  recipients text[] not null check (cardinality(recipients) between 1 and 50),
  status text not null default 'draft' check (status in ('draft','sent','cancelled')),
  revision integer not null default 0 check (revision >= 0),
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (ends_at > starts_at),
  -- An invitation without the link of the room would be useless.
  check (status = 'draft' or meet_link is not null)
);
create index if not exists team_meetings_starts_at on public.team_meetings (starts_at desc);
create index if not exists notifications_team_meetings on public.notifications (related_record_id, created_at) where related_record_type = 'team_meetings';
alter table public.team_meetings enable row level security;
revoke all on public.team_meetings from public, anon, authenticated;
grant select, insert, update, delete on public.team_meetings to service_role;
