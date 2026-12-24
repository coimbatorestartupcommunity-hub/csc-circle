-- Payments run through Cashfree only. This removes what the earlier UPI and gateway trials left behind: personal payee
-- details on events and orders, functions nobody calls any more, and tables without a reader.

-- 1. Events keep no payee details. The triggers stay quiet, because nothing about an event changes for its guests.
alter table public.events disable trigger user;
update public.events
   set settings = (settings - 'upiVpa' - 'upiQrPath' - 'upiPayeeName' - 'paymentNote' - 'paymentInstructions') || jsonb_build_object('registrationMode', 'rsvp'),
       registration_mode = 'rsvp',
       payment_note = null
 where settings ?| array['upiVpa','upiQrPath','upiPayeeName','paymentNote','paymentInstructions'] or registration_mode = 'paid_upi';
alter table public.events enable trigger user;

create or replace function private.sync_event_registration_config()
returns trigger
language plpgsql
security definer
set search_path to ''
as $function$
begin
  new.registration_mode = 'rsvp';
  new.price_per_attendee = nullif(new.settings->>'pricePerAttendee','')::numeric;
  new.max_attendees_per_registration = coalesce(nullif(new.settings->>'maxAttendeesPerRegistration','')::integer, 10);
  new.summary = coalesce(new.settings->>'summary','');
  new.organizer = coalesce(new.settings->>'organizer','');
  new.format = coalesce(new.settings->>'format','offline');
  new.maps_url = nullif(trim(new.settings->>'mapsUrl'),'');
  new.approval_mode = coalesce(new.settings->>'approvalMode','automatic');
  new.cover_image_alt = nullif(trim(new.settings->>'imageAlt'),'');
  return new;
end
$function$;
alter table public.events
  drop column if exists upi_vpa,
  drop column if exists upi_payee_name,
  drop column if exists upi_qr_path,
  drop column if exists payment_note;

-- 2. Functions without a caller. Signed-in people could still call the first one directly, past the registration form.
drop function if exists public.csc_register_event(uuid, text);
drop function if exists private.register_event(uuid, text);
drop function if exists public.submit_rsvp(uuid, text, text, text, text, text, text);
drop function if exists public.csc_acquire_payment_worker_lease(text, integer);
drop function if exists public.csc_release_payment_worker_lease(text, text, integer, integer, bigint, text, bigint, text);

-- 3. Deleting an event no longer looks into the empty table of the first payment trial.
do $$
declare
  body text := pg_get_functiondef('public.csc_delete_event(uuid)'::regprocedure);
  needle constant text := '    or exists (select 1 from public.payments p join public.event_registrations r on r.id = p.registration_id where r.event_id = target)' || chr(10);
begin
  if position('public.payments ' in body) > 0 then
    if position(needle in body) = 0 then raise exception 'csc_delete_event has an unexpected text'; end if;
    execute replace(body, needle, '');
  end if;
end $$;

-- 4. Tables and columns without a reader.
drop table if exists public.razorpay_webhook_events, public.payment_worker_messages, public.event_checkin_challenges,
  public.event_join_sessions, public.guest_email_verifications, public.rsvp_submissions, public.payments;
alter table public.event_payment_orders
  drop column if exists payee_vpa,
  drop column if exists payee_name,
  drop column if exists expected_account_suffix,
  drop column if exists upi_uri,
  drop column if exists claimed_utr,
  drop column if exists verification_started_at,
  drop column if exists guest_token_hash,
  drop column if exists razorpay_order_id,
  drop column if exists razorpay_payment_id,
  drop column if exists razorpay_payment_link_id,
  drop column if exists razorpay_payment_link_url,
  drop column if exists razorpay_payment_method,
  drop column if exists razorpay_captured_at;
