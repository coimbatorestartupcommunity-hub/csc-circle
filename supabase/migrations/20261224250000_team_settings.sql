-- Settings for the team only, such as the link of the team's WhatsApp group. Nobody reads this table through the
-- public API: the server hands a value to signed-in administrators.
create table if not exists public.team_settings (
  key text primary key,
  value text not null check (char_length(value) between 1 and 500),
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id) on delete set null
);
alter table public.team_settings enable row level security;
revoke all on public.team_settings from public, anon, authenticated;
grant select, insert, update, delete on public.team_settings to service_role;
