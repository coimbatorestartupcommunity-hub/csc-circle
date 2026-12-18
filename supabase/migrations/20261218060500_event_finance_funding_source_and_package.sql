begin;

do $$
begin
  create type public.event_expense_funding_source as enum (
    'event_collections',
    'out_of_pocket_advance'
  );
exception
  when duplicate_object then null;
end $$;

alter table public.event_expenses
  add column if not exists funding_source public.event_expense_funding_source;

alter table public.events
  add column if not exists include_financial_reporting_package boolean not null default false;

alter table public.events
  add column if not exists financial_reporting_package_paise bigint
  not null default 0
  constraint events_financial_reporting_package_paise_check
  check (financial_reporting_package_paise in (0, 49900));

update public.event_expenses
set funding_source = 'event_collections',
    notes = case
      when coalesce(btrim(notes), '') = '' then
        'Paid directly from event collections / pool disbursement. No personal or organiser reimbursement is owed.'
      else
        btrim(notes) || ' Pool disbursement: no personal or organiser reimbursement is owed.'
    end,
    updated_at = now()
where event_id = (
  select id from public.events
  where slug = 'women-entrepreneurs-networking-meet'
)
and amount_paise = 500000
and category = 'venue';

update public.event_expenses
set funding_source = 'out_of_pocket_advance',
    paid_by = 'she_builds',
    notes = case
      when coalesce(btrim(notes), '') = '' then
        'Out-of-pocket reimbursable advance. Reimburse 1250.00 INR to She Builds Coimbatore.'
      else
        btrim(notes) || ' Reimburse 1250.00 INR to She Builds Coimbatore.'
    end,
    updated_at = now()
where event_id = (
  select id from public.events
  where slug = 'women-entrepreneurs-networking-meet'
)
and amount_paise = 125000
and (
  lower(description) like '%hamper%'
  or lower(description) like '%she builds%'
);

alter table public.event_expenses
  alter column funding_source set default 'out_of_pocket_advance';

update public.event_expenses
set funding_source = 'out_of_pocket_advance'
where funding_source is null;

alter table public.event_expenses
  alter column funding_source set not null;

commit;
