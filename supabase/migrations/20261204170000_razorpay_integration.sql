-- Razorpay payment gateway support (additive; UPI flow is untouched).
--
-- Settlement does NOT happen in this migration. A verified Razorpay payment is
-- written to event_payment_evidence (bank = 'OTHER') and then fulfilled through
-- the existing csc_fulfill_confirmed_payment() RPC, so registrations, passes and
-- emails use the same audited path as UPI.

begin;

do $$
begin
  if not exists (select 1 from pg_type where typname = 'payment_gateway') then
    create type public.payment_gateway as enum ('upi_direct', 'razorpay');
  end if;
end$$;

alter table public.event_payment_orders
  add column if not exists payment_gateway public.payment_gateway not null default 'upi_direct',
  add column if not exists razorpay_order_id text,
  add column if not exists razorpay_payment_id text,
  add column if not exists razorpay_payment_link_id text,
  add column if not exists razorpay_payment_link_url text,
  add column if not exists razorpay_payment_method text,
  add column if not exists razorpay_captured_at timestamptz;

-- One Razorpay order / payment / link can map to at most one CSC order.
create unique index if not exists uq_orders_razorpay_order_id
  on public.event_payment_orders (razorpay_order_id) where razorpay_order_id is not null;
create unique index if not exists uq_orders_razorpay_payment_id
  on public.event_payment_orders (razorpay_payment_id) where razorpay_payment_id is not null;
create unique index if not exists uq_orders_razorpay_link_id
  on public.event_payment_orders (razorpay_payment_link_id) where razorpay_payment_link_id is not null;

-- Webhook inbox: idempotency (event_id), audit and replay.
create table if not exists public.razorpay_webhook_events (
  id uuid primary key default gen_random_uuid(),
  event_id text not null unique,          -- X-Razorpay-Event-Id header
  event_type text not null,
  payload jsonb not null,
  processed boolean not null default false,
  processed_at timestamptz,
  error_message text,
  created_at timestamptz not null default now()
);

create index if not exists idx_razorpay_webhooks_unprocessed
  on public.razorpay_webhook_events (created_at desc) where not processed;

-- Only rows with a verified signature are ever inserted (the route rejects
-- everything else before writing), so there is no "verified" flag to trust.
alter table public.razorpay_webhook_events enable row level security;
revoke all on table public.razorpay_webhook_events from anon, authenticated;
grant select on table public.razorpay_webhook_events to authenticated;

drop policy if exists razorpay_webhooks_admin_read on public.razorpay_webhook_events;
create policy razorpay_webhooks_admin_read on public.razorpay_webhook_events
  for select to authenticated
  using (private.has_permission('payments.verify'));

commit;
