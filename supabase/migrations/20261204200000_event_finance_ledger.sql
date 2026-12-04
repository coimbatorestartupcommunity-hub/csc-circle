-- Event finance ledger: expenses (with receipt files) used by the post-event financial report.
-- Ticket income comes from event_payment_orders (settled Razorpay orders); only expenses are stored here.
-- Staff-only: RLS on, no anon access, gated by the existing payments.verify permission.
begin;

create table if not exists public.event_expenses (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events(id) on delete restrict,
  description text not null check (length(trim(description)) between 3 and 200),
  category text not null default 'other'
    check (category in ('venue','food','decor','printing','marketing','equipment','speaker','transport','other')),
  amount_paise bigint not null check (amount_paise > 0 and amount_paise <= 100000000),
  paid_by text not null default 'csc'
    check (paid_by in ('csc','rotaract_texcity','she_builds','other')),
  incurred_on date not null default current_date,
  receipt_path text,
  receipt_mime text,
  notes text check (notes is null or length(notes) <= 1000),
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_event_expenses_event on public.event_expenses (event_id, incurred_on);

alter table public.event_expenses enable row level security;
revoke all on table public.event_expenses from anon, authenticated;
grant select on table public.event_expenses to authenticated;

drop policy if exists event_expenses_staff_read on public.event_expenses;
create policy event_expenses_staff_read on public.event_expenses
  for select to authenticated
  using (private.has_permission('payments.verify'));

-- Writes go through server routes using the service role (which bypasses RLS) after an
-- explicit permission check, so no insert/update/delete policy is granted to authenticated.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'event-receipts',
  'event-receipts',
  false,
  8388608,
  array['application/pdf', 'image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do update set
  public = false,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

commit;
