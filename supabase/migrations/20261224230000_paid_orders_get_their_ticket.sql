-- Someone who has paid gets the ticket.
--
-- The booking window is checked when an order is opened (src/lib/payments/orders.ts). It was checked a second time when
-- the payment arrived, so a person who paid just after registration closed, or with a payment link from the waitlist, was
-- charged and got no ticket. The same happened when the order had run out or had been replaced while the payment was on
-- its way. Now only a cancelled event, a full event or a second payment by the same person stops the ticket. Such a
-- payment is marked "needs_review" and reported to the organisers (src/lib/payments/cashfree-orders.ts).
--
-- Every payment passed to this function has been read back from Cashfree. The older ways to confirm a payment (bank alert
-- emails, a transaction number typed in by the customer) are gone.
create or replace function public.csc_fulfill_confirmed_payment(
  p_order_id uuid,
  p_evidence_id uuid,
  p_matched_by text default 'automated_worker',
  p_notes text default null,
  p_user_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_order public.event_payment_orders;
  v_event public.events;
  v_evidence public.event_payment_evidence;
  v_paid_id uuid;
  v_first_pass uuid;
  v_taken integer;
  v_passes integer;
  v_name text;
  v_pass_email text;
  v_pass_id uuid;
begin
  if p_matched_by <> 'automated_worker' then
    raise exception 'Unknown way to confirm a payment: %', p_matched_by;
  end if;

  -- 1. The order.
  select * into v_order from public.event_payment_orders where id = p_order_id for update;
  if not found then
    raise exception 'Order not found: %', p_order_id;
  end if;

  if v_order.status in ('reconciled', 'verified') then
    -- Confirmed before: give the same answer again and change nothing.
    select member_registration_id into v_first_pass from public.paid_event_registrations
      where id = v_order.paid_registration_id;
    select count(*)::integer into v_passes from public.event_registrations
      where paid_registration_id = v_order.paid_registration_id;
    if v_order.paid_registration_id is null
       or v_order.matched_evidence_id is distinct from p_evidence_id
       or v_first_pass is null
       or v_passes <> v_order.attendee_count then
      raise exception 'Reconciled order % has inconsistent fulfillment state', p_order_id;
    end if;
    return jsonb_build_object(
      'ok', true,
      'already_fulfilled', true,
      'order_id', v_order.id,
      'paid_registration_id', v_order.paid_registration_id,
      'primary_pass_id', v_first_pass,
      'attendee_count', v_order.attendee_count
    );
  end if;

  if not coalesce(v_order.consent_payment_terms, false) then
    raise exception 'Order % lacks required affirmative payment terms consent', p_order_id;
  end if;

  -- 2. The event. Locked, so two people can never take the last seat.
  select * into v_event from public.events where id = v_order.event_id for update;
  if not found then
    raise exception 'Event not found: %', v_order.event_id;
  end if;
  if v_event.cancelled_at is not null then
    raise exception 'The event was cancelled.';
  end if;
  if v_event.status not in ('published', 'archived') then
    raise exception 'The event is not published.';
  end if;

  if v_event.capacity is not null then
    select count(*)::integer into v_taken from public.event_registrations
      where event_id = v_event.id and status in ('confirmed', 'checked_in');
    if v_taken + v_order.attendee_count > v_event.capacity then
      raise exception 'The event is full: % of % seats are taken and this booking needs %.',
        v_taken, v_event.capacity, v_order.attendee_count;
    end if;
  end if;

  if exists (
    select 1 from public.paid_event_registrations
    where event_id = v_order.event_id
      and lower(email) = lower(v_order.email)
      and status not in ('rejected', 'cancelled')
      and id is distinct from v_order.paid_registration_id
  ) then
    raise exception 'This person already has a confirmed booking for this event, so this looks like a second payment.';
  end if;

  -- 3. The payment.
  select * into v_evidence from public.event_payment_evidence where id = p_evidence_id for update;
  if not found then
    raise exception 'Evidence not found: %', p_evidence_id;
  end if;
  if v_evidence.matched_order_id is not null and v_evidence.matched_order_id <> v_order.id then
    raise exception 'Evidence % is already matched to another order: %', p_evidence_id, v_evidence.matched_order_id;
  end if;
  if v_evidence.auth_status <> 'authenticated' then
    raise exception 'Evidence % failed authentication (status: %)', p_evidence_id, v_evidence.auth_status;
  end if;
  if v_evidence.direction <> 'CREDIT' then
    raise exception 'Evidence % direction is not CREDIT: %', p_evidence_id, v_evidence.direction;
  end if;
  if v_evidence.currency <> v_order.currency then
    raise exception 'Evidence currency % does not match order currency %', v_evidence.currency, v_order.currency;
  end if;
  if v_evidence.amount_paise <> v_order.amount_paise then
    raise exception 'Evidence amount % paise does not match order amount % paise', v_evidence.amount_paise, v_order.amount_paise;
  end if;
  if v_evidence.transaction_info_raw !~* ('(^|[^A-Z0-9-])' || v_order.order_reference || '([^A-Z0-9-]|$)') then
    raise exception 'The payment does not name the order reference %', v_order.order_reference;
  end if;

  -- 4. The booking.
  v_paid_id := coalesce(v_order.paid_registration_id, gen_random_uuid());
  insert into public.paid_event_registrations (
    id, event_id, user_id, reference, status, full_name, email, whatsapp, organization, role, attendee_count,
    additional_attendee_names, referral_source, dietary_accessibility_notes, total_amount_paid, upi_transaction_ref,
    payment_evidence_type, payment_evidence_id, consent_contact, consent_payment_terms, reviewed_at, review_note
  ) values (
    v_paid_id, v_order.event_id, v_order.user_id, 'CSC-EVT-' || upper(replace(gen_random_uuid()::text, '-', '')),
    'confirmed', v_order.full_name, lower(v_order.email), v_order.whatsapp, v_order.organization, v_order.role,
    v_order.attendee_count, v_order.additional_attendee_names, v_order.referral_source,
    v_order.dietary_accessibility_notes, round(v_order.amount_paise::numeric / 100.0, 2), v_evidence.utr,
    'authenticated_bank_alert', v_evidence.id, coalesce(v_order.consent_contact, false), v_order.consent_payment_terms,
    clock_timestamp(), coalesce(p_notes, 'Payment ' || v_evidence.utr)
  )
  on conflict (id) do update set
    status = 'confirmed',
    user_id = coalesce(excluded.user_id, paid_event_registrations.user_id),
    payment_evidence_type = excluded.payment_evidence_type,
    payment_evidence_id = excluded.payment_evidence_id,
    upi_transaction_ref = excluded.upi_transaction_ref,
    reviewed_at = excluded.reviewed_at,
    review_note = excluded.review_note;

  -- 5. One pass for each person, in the order the names were given. No made-up names: if one is missing, nothing is saved.
  --    The booking form asks for everybody's own email address and stores it as "[Attendee 2] name | email | ...". That
  --    person's pass goes there, and shows up when they sign in with it. Without one it stays with the person who booked.
  select count(*)::integer into v_passes from public.event_registrations where paid_registration_id = v_paid_id;
  if v_passes = 0 then
    for v_name, v_pass_email in
      select name, coalesce((
        select lower(line[2])
        from regexp_matches(coalesce(v_order.dietary_accessibility_notes, ''), '^\[Attendee (\d+)\] [^|]+ \| ([^@[:space:]|]+@[^@[:space:]|]+\.[^@[:space:]|]+) \|', 'gn') as line
        where line[1]::integer = people.n + 1
        limit 1
      ), lower(v_order.email))
      from (
        select 0 as n, btrim(v_order.full_name, E' \t\r\n') as name
        union all
        select t.n, btrim(t.name, E' \t\r\n')
        from regexp_split_to_table(coalesce(v_order.additional_attendee_names, ''), E'[\r\n;]+') with ordinality as t(name, n)
      ) people
      where name <> ''
      order by n
      limit v_order.attendee_count
    loop
      insert into public.event_registrations (
        event_id, user_id, attendee_name, reference, pass_token, status, payment, paid_registration_id, source, source_email,
        created_at
      ) values (
        v_order.event_id, case when v_pass_email = lower(v_order.email) then v_order.user_id end, v_name,
        'CSC-EVT-' || upper(replace(gen_random_uuid()::text, '-', '')),
        replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', ''),
        'confirmed', 'paid', v_paid_id, 'platform', v_pass_email, clock_timestamp()
      )
      returning id into v_pass_id;
      v_first_pass := coalesce(v_first_pass, v_pass_id);
      v_passes := v_passes + 1;
    end loop;
  else
    select id into v_first_pass from public.event_registrations
      where paid_registration_id = v_paid_id order by created_at, id limit 1;
  end if;

  if v_passes <> v_order.attendee_count then
    raise exception 'Pass generation invariant violation: order % expected % attendees but only % names were given',
      p_order_id, v_order.attendee_count, v_passes;
  end if;
  if exists (
    select 1 from public.event_registrations where paid_registration_id = v_paid_id
    group by lower(btrim(attendee_name, E' \t\r\n')) having count(*) > 1
  ) then
    raise exception 'Pass generation invariant violation: duplicate attendee identities';
  end if;
  update public.paid_event_registrations set member_registration_id = v_first_pass where id = v_paid_id;

  -- 6. The order, the payment and the audit trail.
  update public.event_payment_orders
  set status = 'reconciled', matched_evidence_id = v_evidence.id, matched_at = clock_timestamp(),
      paid_registration_id = v_paid_id, updated_at = clock_timestamp()
  where id = v_order.id;

  update public.event_payment_evidence
  set reconciliation_state = 'matched', matched_order_id = v_order.id
  where id = v_evidence.id;

  insert into public.event_payment_reconciliation (order_id, evidence_id, matched_by, notes, reconciled_at)
  values (v_order.id, v_evidence.id, p_matched_by, p_notes, clock_timestamp())
  on conflict (order_id) do update set
    evidence_id = excluded.evidence_id, matched_by = excluded.matched_by,
    notes = excluded.notes, reconciled_at = excluded.reconciled_at;

  insert into public.event_payment_events (order_id, event_type, details)
  values (v_order.id, 'payment_reconciled', jsonb_build_object(
    'evidence_id', v_evidence.id,
    'utr', v_evidence.utr,
    'matched_by', p_matched_by,
    'amount_paise', v_evidence.amount_paise,
    'paid_registration_id', v_paid_id,
    'primary_pass_id', v_first_pass,
    'attendee_count', v_order.attendee_count
  ));

  insert into public.event_payment_attributions (
    order_id, evidence_id, attribution_method, bank_order_reference, verification_source, policy_version,
    eligible_for_settlement, consumed_at, supporting_evidence
  ) values (
    v_order.id, v_evidence.id, 'bank_order_reference', v_order.order_reference, 'automated_reconciler', 'csc-settlement-v3',
    true, clock_timestamp(),
    jsonb_build_object('matched_by', p_matched_by, 'utr', v_evidence.utr, 'memo', v_evidence.transaction_info_raw, 'notes', p_notes)
  )
  on conflict (order_id) do update set consumed_at = clock_timestamp();

  -- 7. The confirmation email. The remaining passes of a group are queued by the website (ensureEventPassEmail).
  perform private.enqueue_email(
    'EventConfirmed', 'event_registrations', v_first_pass, v_order.user_id, lower(v_order.email),
    jsonb_build_object(
      'status', 'confirmed',
      'reference', (select reference from public.event_registrations where id = v_first_pass),
      'eventTitle', v_event.title,
      'name', v_order.full_name,
      'attendeeCount', v_order.attendee_count,
      'totalAmountPaid', round(v_order.amount_paise::numeric / 100.0, 2)
    ),
    false,
    'order:' || v_order.id
  );

  return jsonb_build_object(
    'ok', true,
    'order_id', v_order.id,
    'evidence_id', v_evidence.id,
    'paid_registration_id', v_paid_id,
    'primary_pass_id', v_first_pass,
    'attendee_count', v_order.attendee_count
  );
end $function$;

revoke all on function public.csc_fulfill_confirmed_payment(uuid, uuid, text, text, uuid) from public, anon, authenticated;
grant execute on function public.csc_fulfill_confirmed_payment(uuid, uuid, text, text, uuid) to service_role;

-- An order no longer names a private bank account.
alter table public.event_payment_orders
  alter column payee_vpa drop default,
  alter column payee_vpa drop not null,
  alter column payee_name drop default,
  alter column payee_name drop not null,
  alter column expected_account_suffix drop default,
  alter column expected_account_suffix drop not null,
  alter column upi_uri drop not null;

-- The table also holds bank credits the old mailbox reader saved that belong to no booking. They are nobody else's business.
drop policy if exists payment_evidence_admin_read on public.event_payment_evidence;
create policy payment_evidence_admin_read on public.event_payment_evidence for select to authenticated
  using (matched_order_id is not null and private.has_permission('payments.verify'));
