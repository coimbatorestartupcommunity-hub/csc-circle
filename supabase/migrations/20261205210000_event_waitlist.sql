-- Event waitlist: people who ask for a seat after registration has closed.
-- No payment is taken when someone joins. An admin calls them, then sends a single-use payment link
-- (email + WhatsApp). The link lets that one person check out even though registration is closed.
create table if not exists public.event_waitlist (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events(id) on delete cascade,
  full_name text not null check (char_length(full_name) between 2 and 100),
  email text not null check (char_length(email) between 3 and 254),
  whatsapp text not null check (char_length(whatsapp) between 8 and 20),
  organization text check (organization is null or char_length(organization) <= 120),
  notes text check (notes is null or char_length(notes) <= 500),
  status text not null default 'waiting' check (status in ('waiting', 'invited', 'cancelled')),
  invite_token_hash text,
  invited_at timestamptz,
  invite_expires_at timestamptz,
  invited_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists event_waitlist_event_email_key on public.event_waitlist (event_id, lower(email));
create unique index if not exists event_waitlist_invite_token_key on public.event_waitlist (invite_token_hash) where invite_token_hash is not null;
create index if not exists event_waitlist_event_idx on public.event_waitlist (event_id, created_at);

-- Only the server (service role) reads or writes this table; nothing is exposed to browsers directly.
alter table public.event_waitlist enable row level security;
revoke all on public.event_waitlist from anon, authenticated;

-- Women Entrepreneurs Networking Meet: turn the waitlist on, with instructions shown after registration closes.
update public.events
set settings = coalesce(settings, '{}'::jsonb) || jsonb_build_object(
  'allowWaitlist', true,
  'specialInstructions', 'Registration for this event closed on 17 December 2026. If you missed it, you can join the waitlist. If a seat becomes available, we will contact you by email or WhatsApp before the event. Joining the waitlist does not confirm a seat, and no payment is taken until your seat is confirmed. Please do not come to the venue without a confirmed QR entry pass.'
)
where slug = 'women-entrepreneurs-networking-meet';
