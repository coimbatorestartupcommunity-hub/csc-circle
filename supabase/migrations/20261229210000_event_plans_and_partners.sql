-- The plan of the year, and the communities, colleges and companies the team wants to work with. Nobody reads these tables
-- through the public API: the server shows them to administrators, and to visitors only the confirmed dates.
create table if not exists public.event_plans (
  id uuid primary key default gen_random_uuid(),
  online boolean not null default false,
  title text not null check (char_length(title) between 3 and 140),
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  place text not null default '' check (char_length(place) <= 140),
  partner text not null default '' check (char_length(partner) <= 200),
  seats integer check (seats is null or seats between 1 and 10000),
  -- Null while nobody has decided it yet, 0 for a free event.
  price_paise integer check (price_paise is null or price_paise >= 0),
  sponsor_goal_paise integer check (sponsor_goal_paise is null or sponsor_goal_paise >= 0),
  lead text check (lead is null or lead = lower(lead)),
  state text not null default 'idea' check (state in ('idea','talking','confirmed','cancelled')),
  called boolean not null default false,
  date_ok boolean not null default false,
  hall_ok boolean not null default false,
  sponsor_ok boolean not null default false,
  notes text not null default '' check (char_length(notes) <= 1000),
  -- The page of the event, once it exists on the website.
  event_id uuid references public.events(id) on delete set null,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (ends_at > starts_at)
);
create index if not exists event_plans_starts_at on public.event_plans (starts_at);
create index if not exists event_plans_event on public.event_plans (event_id) where event_id is not null;

create table if not exists public.partner_contacts (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 2 and 140),
  kind text not null check (kind in ('community','incubator','college','industry','company','government')),
  place text not null check (char_length(place) between 2 and 60),
  about text not null default '' check (char_length(about) <= 500),
  email text not null default '' check (char_length(email) <= 254),
  phone text not null default '' check (char_length(phone) <= 40),
  link text not null default '' check (link = '' or link ~ '^https://'),
  instagram text not null default '' check (char_length(instagram) <= 60),
  priority boolean not null default false,
  responsible text check (responsible is null or responsible = lower(responsible)),
  state text not null default 'new' check (state in ('new','called','answered','agreed','declined')),
  next_step text not null default '' check (char_length(next_step) <= 300),
  next_step_on date,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
-- The same organisation is not added twice.
create unique index if not exists partner_contacts_name on public.partner_contacts (lower(name));

alter table public.event_plans enable row level security;
alter table public.partner_contacts enable row level security;
revoke all on public.event_plans, public.partner_contacts from public, anon, authenticated;
grant select, insert, update, delete on public.event_plans, public.partner_contacts to service_role;
