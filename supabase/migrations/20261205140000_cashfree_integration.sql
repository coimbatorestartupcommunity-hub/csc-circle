-- Cashfree payment gateway (replaces Razorpay for online checkout).
--
-- Additive on purpose: the earlier razorpay_* columns, the razorpay_webhook_events table and the
-- 'razorpay' enum value stay in place so old orders, receipts and finance reports keep their history.
-- Nothing in the application writes to them any more.
--
-- Settlement does not happen here. A verified Cashfree payment is written to event_payment_evidence
-- (bank = 'OTHER') and fulfilled through csc_fulfill_confirmed_payment(), the same audited path as UPI.

alter type public.payment_gateway add value if not exists 'cashfree';

alter table public.event_payment_orders
  add column if not exists cashfree_order_id text,
  add column if not exists cashfree_payment_id text,
  add column if not exists cashfree_payment_session_id text,
  add column if not exists cashfree_payment_method text,
  add column if not exists cashfree_captured_at timestamptz;

-- One Cashfree order / payment maps to at most one CSC order.
create unique index if not exists uq_orders_cashfree_order_id
  on public.event_payment_orders (cashfree_order_id) where cashfree_order_id is not null;
create unique index if not exists uq_orders_cashfree_payment_id
  on public.event_payment_orders (cashfree_payment_id) where cashfree_payment_id is not null;

-- Webhook inbox: idempotency, audit and replay. Only rows with a verified signature are inserted.
create table if not exists public.cashfree_webhook_events (
  id uuid primary key default gen_random_uuid(),
  event_id text not null unique,
  event_type text not null,
  payload jsonb not null,
  processed boolean not null default false,
  processed_at timestamptz,
  error_message text,
  created_at timestamptz not null default now()
);

create index if not exists idx_cashfree_webhooks_unprocessed
  on public.cashfree_webhook_events (created_at desc) where not processed;

alter table public.cashfree_webhook_events enable row level security;
revoke all on table public.cashfree_webhook_events from anon, authenticated;
grant select on table public.cashfree_webhook_events to authenticated;

drop policy if exists cashfree_webhooks_admin_read on public.cashfree_webhook_events;
create policy cashfree_webhooks_admin_read on public.cashfree_webhook_events
  for select to authenticated
  using (private.has_permission('payments.verify'));

-- Events that were set up for Razorpay checkout now use Cashfree.
update public.events
set settings = jsonb_set(settings, '{paymentGateway}', '"cashfree"')
where settings->>'paymentGateway' = 'razorpay';
