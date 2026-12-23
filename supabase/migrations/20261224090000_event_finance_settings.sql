-- Event finance: per-event partners, payment gateway taxes, adjustments, reimbursement status, and closing an event's payments.
begin;

-- An 'adjustment' is an amount charged back to a partner. It lowers the net expenses and what that partner is owed.
alter table public.event_expenses
  add column if not exists entry_type text not null default 'expense';
alter table public.event_expenses drop constraint if exists event_expenses_entry_type_check;
alter table public.event_expenses add constraint event_expenses_entry_type_check
  check (entry_type in ('expense', 'adjustment') and (entry_type = 'expense' or paid_by <> 'other'));

-- Partners are chosen per event, so any partner key is allowed ('other' means someone outside the partners).
alter table public.event_expenses drop constraint if exists event_expenses_paid_by_check;
alter table public.event_expenses add constraint event_expenses_paid_by_check check (paid_by ~ '^[a-z0-9_]{2,40}$');

alter table public.event_expenses drop constraint if exists event_expenses_category_check;
alter table public.event_expenses add constraint event_expenses_category_check
  check (category in ('venue','food','hampers','decor','printing','marketing','equipment','speaker','transport','other'));

create table if not exists public.event_finance_settings (
  event_id uuid primary key references public.events(id) on delete cascade,
  -- [{"key": "csc", "name": "Coimbatore Startup Community", "logo": "builtin:csc"}]
  partners jsonb not null default '[]'::jsonb check (jsonb_typeof(partners) = 'array' and jsonb_array_length(partners) <= 6),
  pg_tax_paise bigint not null default 0 check (pg_tax_paise between 0 and 100000000),
  reimbursed_partners text[] not null default '{}',
  report_date date,
  closed_at timestamptz,
  closed_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now()
);

alter table public.event_finance_settings enable row level security;
revoke all on table public.event_finance_settings from anon, authenticated;
grant select on table public.event_finance_settings to authenticated;
grant all on table public.event_finance_settings to service_role;

drop policy if exists event_finance_settings_staff_read on public.event_finance_settings;
create policy event_finance_settings_staff_read on public.event_finance_settings
  for select to authenticated
  using (private.has_permission('payments.verify'));

-- While an event's payments are closed, its ledger cannot be changed, whoever writes to it.
create or replace function private.guard_closed_event_ledger() returns trigger
language plpgsql security definer set search_path to '' as $function$
declare target uuid = case when tg_op = 'DELETE' then old.event_id else new.event_id end;
begin
  if exists (select 1 from public.event_finance_settings s where s.event_id = target and s.closed_at is not null) then
    raise exception 'event payments are closed' using errcode = 'P0001';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end $function$;

drop trigger if exists guard_closed_event_ledger on public.event_expenses;
create trigger guard_closed_event_ledger before insert or update or delete on public.event_expenses
  for each row execute function private.guard_closed_event_ledger();

-- The networking meet was organised by three partners.
insert into public.event_finance_settings (event_id, partners)
select id, '[
  {"key":"csc","name":"Coimbatore Startup Community","logo":"builtin:csc"},
  {"key":"rotaract_texcity","name":"Rotaract Club of Coimbatore Texcity","logo":"builtin:rotaract-texcity"},
  {"key":"she_builds","name":"She Builds Coimbatore","logo":"builtin:she-builds-coimbatore"}
]'::jsonb
from public.events where slug = 'women-entrepreneurs-networking-meet'
on conflict (event_id) do nothing;

commit;
