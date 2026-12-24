-- 1. Saving an event.
--    * A draft that was published later kept registration on "coming-soon", so everybody who tried to register was refused.
--    * "Completed" could be ticked by mistake but never taken back.
--    * A hidden event could not be edited.
create or replace function private.save_event(payload jsonb, target uuid)
returns uuid
language plpgsql
security definer
set search_path to ''
as $function$
declare
  e public.events;
  out_id uuid;
  start_at timestamptz;
  end_at timestamptz;
  capacity integer;
  price integer;
  target_state text;
begin
  if not private.has_permission(case when target is null then 'events.create' else 'events.update' end) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if payload->>'status' = 'published' and not private.has_permission('events.publish') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if length(trim(payload->>'title')) not between 3 and 140
    or payload->>'slug' !~ '^[a-z0-9-]{3,160}$'
    or length(payload->>'description') not between 10 and 4000
    or payload->>'category' not in ('meetup','pitch-session','workshop','networking','consultation') then
    raise exception 'invalid event';
  end if;
  if payload->>'status' not in ('draft','published','archived') or payload->>'admission' not in ('free','paid') then
    raise exception 'invalid event';
  end if;

  start_at = ((payload->>'date') || 'T' || (payload->>'startTime') || ':00+05:30')::timestamptz;
  end_at = ((payload->>'date') || 'T' || (payload->>'endTime') || ':00+05:30')::timestamptz;
  if end_at <= start_at then raise exception 'invalid event times'; end if;
  capacity = nullif(payload->>'capacity','')::integer;
  if capacity is not null and capacity < 1 then raise exception 'invalid capacity'; end if;
  price = case when payload->>'admission' = 'paid' then round((payload->>'price')::numeric*100)::integer else 0 end;
  if payload->>'admission' = 'paid' and (price is null or price <= 0) then raise exception 'invalid price'; end if;
  if coalesce(payload->>'currency','INR') <> 'INR' then raise exception 'unsupported currency'; end if;

  if target is not null then
    select * into e from public.events where id=target for update;
    if not found then raise exception 'not found'; end if;
    if exists(select 1 from public.event_registrations where event_id=target and status in ('confirmed','checked_in'))
      and (e.price_minor<>price or e.admission<>payload->>'admission') then
      raise exception 'cannot change confirmed ticket pricing';
    end if;
    if capacity is not null and capacity < (select count(*) from public.event_registrations where event_id=target and status in ('confirmed','checked_in')) then
      raise exception 'capacity below confirmed count';
    end if;
  end if;
  -- "archived" means hidden. Hiding is a button of its own; here it only lets a hidden event be edited while it stays hidden.
  if payload->>'status' = 'archived' and e.status is distinct from 'archived' then raise exception 'invalid event'; end if;

  target_state := case
    when coalesce((payload->>'completed')::boolean, false) then 'completed'
    when payload->>'status' = 'draft' then 'coming-soon'
    -- An event that was already online keeps what the administrator chose for it.
    when e.status in ('published','archived') and e.registration_state in ('open','closed','full') then e.registration_state
    else 'open'
  end;

  insert into public.events(
    id,slug,title,category,description,cover_image,starts_at,ends_at,location,venue,
    capacity,registration_deadline,status,admission,registration_state,price_minor,settings
  ) values (
    coalesce(target,gen_random_uuid()),payload->>'slug',payload->>'title',payload->>'category',
    payload->>'description',nullif(payload->>'coverImage',''),start_at,end_at,
    coalesce(nullif(payload->>'venueAddress',''),'Coimbatore'),nullif(payload->>'venueName',''),
    capacity,nullif(payload->>'registrationDeadline','')::timestamptz,
    (payload->>'status')::public.publication_status,payload->>'admission',
    target_state,
    price,
    case when e.settings is not null then e.settings || payload else payload end
  )
  on conflict(id) do update set
    slug=excluded.slug,title=excluded.title,category=excluded.category,description=excluded.description,
    cover_image=excluded.cover_image,starts_at=excluded.starts_at,ends_at=excluded.ends_at,
    location=excluded.location,venue=excluded.venue,capacity=excluded.capacity,
    registration_deadline=excluded.registration_deadline,status=excluded.status,
    admission=excluded.admission,registration_state=excluded.registration_state,
    price_minor=excluded.price_minor,settings=excluded.settings
  returning id into out_id;

  perform private.record_operation('event.'||(payload->>'status'),'event',out_id,
    jsonb_build_object('status',e.status),jsonb_build_object('status',payload->>'status'),null);
  return out_id;
end;
$function$;

-- 2. The details a person gives for a free event (WhatsApp number, company, role) are stored like those for a paid one.
--    The table accepted only amounts above zero, so for free events they were lost.
alter table public.paid_event_registrations drop constraint if exists paid_event_registrations_total_amount_paid_check;
alter table public.paid_event_registrations add constraint paid_event_registrations_total_amount_paid_check check (total_amount_paid >= 0);

-- 3. Registering for a free event: one step that checks the event, the seats and earlier registrations, and stores the
--    booking with a pass for every person, or changes nothing. A paid event can never be entered this way.
create or replace function public.csc_register_for_free_event(p_event_id uuid, p_user_id uuid, p_booking jsonb)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_event public.events;
  v_email text := lower(btrim(p_booking->>'email'));
  v_others jsonb := coalesce(p_booking->'others', '[]'::jsonb);
  v_seats integer := 1 + jsonb_array_length(v_others);
  v_taken integer;
  v_booking uuid;
  v_first public.event_registrations;
  v_person jsonb;
begin
  if p_user_id is null or v_email is null or v_email = '' then
    raise exception 'a signed-in person with an email address is needed' using errcode = '22023';
  end if;
  select * into v_event from public.events where id = p_event_id for update;
  if not found or v_event.status <> 'published' then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
  if v_event.admission <> 'free' then return jsonb_build_object('ok', false, 'reason', 'paid'); end if;

  select * into v_first from public.event_registrations
    where event_id = v_event.id and status in ('confirmed', 'checked_in') and (lower(source_email) = v_email or user_id = p_user_id)
    order by created_at limit 1;
  if found then
    return jsonb_build_object('ok', true, 'already', true, 'pass_id', v_first.id, 'reference', v_first.reference);
  end if;

  -- Somebody who was offered a seat from the waitlist can still register after registration has closed.
  if v_event.ends_at <= now() or (
       coalesce((p_booking->>'invited')::boolean, false) is false
       and (v_event.registration_state <> 'open' or (v_event.registration_deadline is not null and v_event.registration_deadline <= now()))
     ) then
    return jsonb_build_object('ok', false, 'reason', 'closed');
  end if;
  if v_seats > v_event.max_attendees_per_registration then
    return jsonb_build_object('ok', false, 'reason', 'too_many', 'limit', v_event.max_attendees_per_registration);
  end if;
  if v_event.capacity is not null then
    select count(*)::integer into v_taken from public.event_registrations where event_id = v_event.id and status in ('confirmed', 'checked_in');
    if v_taken + v_seats > v_event.capacity then
      return jsonb_build_object('ok', false, 'reason', 'full', 'left', greatest(v_event.capacity - v_taken, 0));
    end if;
  end if;

  insert into public.paid_event_registrations (
    event_id, user_id, status, full_name, email, whatsapp, organization, role, attendee_count, additional_attendee_names,
    referral_source, dietary_accessibility_notes, total_amount_paid, upi_transaction_ref, payment_evidence_type,
    consent_contact, consent_payment_terms, reviewed_at, review_note
  ) values (
    v_event.id, p_user_id, 'confirmed', btrim(p_booking->>'full_name'), v_email, btrim(p_booking->>'whatsapp'),
    btrim(p_booking->>'organization'), (p_booking->>'role')::public.paid_registration_role, v_seats,
    nullif(btrim(p_booking->>'additional_attendee_names'), ''),
    nullif(p_booking->>'referral_source', '')::public.paid_registration_referral, nullif(btrim(p_booking->>'notes'), ''),
    0, 'FREE', 'authenticated_bank_alert', coalesce((p_booking->>'consent_contact')::boolean, false), true,
    clock_timestamp(), 'Free registration on the website'
  )
  returning id into v_booking;

  insert into public.event_registrations (event_id, user_id, attendee_name, reference, pass_token, status, payment, paid_registration_id, source, source_email, created_at)
  values (
    v_event.id, p_user_id, btrim(p_booking->>'full_name'), 'CSC-EVT-' || upper(replace(gen_random_uuid()::text, '-', '')),
    replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', ''), 'confirmed', 'not_required', v_booking, 'platform', v_email, clock_timestamp()
  )
  returning * into v_first;

  -- Everybody else in the group gets an own pass at their own address.
  for v_person in select * from jsonb_array_elements(v_others) loop
    insert into public.event_registrations (event_id, attendee_name, reference, pass_token, status, payment, paid_registration_id, source, source_email, created_at)
    values (
      v_event.id, btrim(v_person->>'name'), 'CSC-EVT-' || upper(replace(gen_random_uuid()::text, '-', '')),
      replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', ''), 'confirmed', 'not_required', v_booking, 'platform',
      coalesce(nullif(lower(btrim(v_person->>'email')), ''), v_email), clock_timestamp()
    );
  end loop;
  update public.paid_event_registrations set member_registration_id = v_first.id where id = v_booking;

  return jsonb_build_object('ok', true, 'already', false, 'pass_id', v_first.id, 'reference', v_first.reference, 'booking_id', v_booking);
end $function$;
revoke all on function public.csc_register_for_free_event(uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.csc_register_for_free_event(uuid, uuid, jsonb) to service_role;

-- 4. Emails. A person who is confirmed at once got two emails with opposite texts: "received, not confirmed yet" and
--    "confirmed". The email about a payment proof belongs to the old way of paying.
CREATE OR REPLACE FUNCTION private.submission_notification()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  r jsonb=to_jsonb(new);
  template text;
  alert text;
  recipient uuid;
  address text;
  details jsonb;
  e public.events;
  profile_name text;
begin
  -- A confirmed pass has its own confirmation email. "Received, not confirmed yet" would contradict it.
  if tg_table_name='event_registrations' and r->>'status'='confirmed' then return new; end if;

  case tg_table_name
    when 'membership_claims' then template='MembershipApplicationReceived'; alert='MembershipAdminAlert';
    when 'rsvp_submissions' then template='EventRSVPReceived'; alert='EventRSVPAdminAlert';
    when 'consultation_submissions' then template='ConsultationReceived'; alert='ConsultationAdminAlert';
    when 'reviews' then template='CommunityReviewReceived'; alert='ReviewAdminAlert';
    when 'directory_startups' then template='StartupSubmissionReceived'; alert='StartupAdminAlert';
    when 'event_registrations' then template='EventRSVPReceived'; alert='EventRSVPAdminAlert';
    else return new;
  end case;

  recipient=nullif(r->>'user_id','')::uuid;
  address=coalesce(r->>'linked_account_email',r->>'email');
  select coalesce(p.display_name,p.full_name) into profile_name
    from public.profiles p where p.id=recipient;

  details=jsonb_strip_nulls(jsonb_build_object(
    'name',coalesce(r->>'full_name',profile_name),
    'email',address,
    'reference',coalesce(r->>'reference',new.id::text),
    'status',coalesce(r->>'status',r->>'moderation'),
    'applicantType',r->>'applicant_type',
    'designation',r->>'designation',
    'startupAffiliation',r->>'startup_affiliation',
    'startupName',r->>'name',
    'slug',r->>'slug',
    'industry',r->>'industry',
    'startupStage',r->>'stage',
    'website',r->>'website',
    'description',r->>'description',
    'goal',coalesce(r->>'goal',r->>'challenge'),
    'rating',r->>'rating',
    'review',r->>'review'
  ));

  if r->>'event_id' is not null then
    select * into e from public.events where id=(r->>'event_id')::uuid;
    if found then
      details=details||jsonb_strip_nulls(jsonb_build_object(
        'eventTitle',coalesce(r->>'event_label',e.title),
        'eventCategory',e.category,
        'slug',e.slug,
        'startsAt',e.starts_at,
        'endsAt',e.ends_at,
        'venue',e.venue,
        'location',e.location,
        'admission',e.admission,
        'priceMinor',e.price_minor,
        'registrationState',e.registration_state,
        'registrationDeadline',e.registration_deadline
      ));
    end if;
  elsif tg_table_name='rsvp_submissions' and r->>'event_label' is not null then
    details=details||jsonb_build_object('eventTitle',r->>'event_label');
  end if;

  if tg_table_name='consultation_submissions' then
    details=details||jsonb_strip_nulls(jsonb_build_object('startupName',r->>'startup','goal',r->>'challenge'));
  end if;

  perform private.enqueue_email(template,tg_table_name,new.id,recipient,address,details,false);
  perform private.enqueue_email(alert,tg_table_name,new.id,null,null,details,true);
  return new;
end $function$;
drop trigger if exists paid_event_registration_email on public.paid_event_registrations;
drop function if exists private.notify_paid_event_registration();

-- 5. When the last pass of a booking is cancelled, the booking is cancelled too. It used to stay confirmed, and the person
--    could not register for the event again.
create or replace function private.close_booking_without_passes()
returns trigger
language plpgsql
security definer
set search_path to ''
as $function$
begin
  if new.status in ('cancelled', 'refunded') and old.status is distinct from new.status and new.paid_registration_id is not null
     and not exists (
       select 1 from public.event_registrations
       where paid_registration_id = new.paid_registration_id and status not in ('cancelled', 'refunded')
     ) then
    update public.paid_event_registrations set status = 'cancelled' where id = new.paid_registration_id and status <> 'cancelled';
  end if;
  return new;
end $function$;
drop trigger if exists close_booking_without_passes on public.event_registrations;
create trigger close_booking_without_passes after update of status on public.event_registrations
  for each row execute function private.close_booking_without_passes();

-- 6. Confirming a registration by hand needs no membership. The rules for the old payment table are gone.
CREATE OR REPLACE FUNCTION private.admin_action(kind text, target uuid, decision text, reason text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare old_data jsonb; new_data jsonb; recipient uuid; r public.event_registrations; e public.events; c public.membership_claims; n integer;
begin
 if not private.account_allowed() then raise exception 'forbidden' using errcode='42501'; end if;
 if length(coalesce(reason,''))>1000 then raise exception 'invalid reason'; end if;
 if decision in ('rejected','suspended','revoked','cancelled') and length(trim(coalesce(reason,'')))<5 then raise exception 'reason required'; end if;
 case kind
 when 'claim' then
  if not private.has_permission('members.approve') then raise exception 'forbidden' using errcode='42501'; end if;
  select * into c from public.membership_claims where id=target for update;
  if not found then raise exception 'not found'; end if;
  if decision not in ('pending_verification','active','rejected') then raise exception 'invalid transition'; end if;
  if c.status not in ('claim_submitted','pending_verification','approved') then raise exception 'claim already decided'; end if;
  if decision='active' and c.status not in ('pending_verification','approved') then raise exception 'verify claim first'; end if;
  old_data=to_jsonb(c); recipient=c.user_id;
  update public.membership_claims set status=decision::public.membership_status where id=target;
  if decision='active' then
   if not exists(select 1 from auth.users where id=c.user_id and email_confirmed_at is not null) then raise exception 'unverified account'; end if;
   update public.memberships set status='active',member_number=coalesce(member_number,public.next_member_number()),issued_at=coalesce(issued_at,now()) where user_id=c.user_id and status not in ('suspended','revoked');
   if not found then raise exception 'membership unavailable'; end if;
  end if;
  new_data=jsonb_build_object('status',decision,'reason',reason);
 when 'member' then
  if not private.has_permission('members.suspend') then raise exception 'forbidden' using errcode='42501'; end if;
  if decision not in ('suspended','revoked','active') then raise exception 'invalid transition'; end if;
  select to_jsonb(m) into old_data from public.memberships m where user_id=target for update;
  if old_data is null then raise exception 'not found'; end if;
  if decision='active' and (old_data->>'status'<>'suspended' or old_data->>'member_number' is null) then raise exception 'not eligible for reactivation'; end if;
  update public.memberships set status=decision::public.membership_status,verification_token=replace(gen_random_uuid()::text,'-','')||replace(gen_random_uuid()::text,'-','') where user_id=target;
  recipient=target; new_data=jsonb_build_object('status',decision,'reason',reason);
 when 'registration' then
  if not private.has_permission('registrations.approve') then raise exception 'forbidden' using errcode='42501'; end if;
  -- All approvals serialize on the event before locking a registration.
  select * into e from public.events where id=(select event_id from public.event_registrations where id=target) for update;
  select * into r from public.event_registrations where id=target for update;
  if not found then raise exception 'not found'; end if;
  if decision not in ('confirmed','waitlisted','cancelled') then raise exception 'invalid transition'; end if;
  if r.status::text=decision then return jsonb_build_object('ok',true,'status',decision); end if;
  if r.status in ('cancelled','refunded','checked_in') then raise exception 'registration closed'; end if;
  if decision='confirmed' then
   if e.status<>'published' or e.ends_at<=now() then raise exception 'event unavailable'; end if;
   -- An event pass does not need a membership: guests and people who claim their membership later get one as well.
   if e.admission='paid' and r.payment<>'paid' then raise exception 'payment not verified'; end if;
   select count(*) into n from public.event_registrations where event_id=e.id and status in ('confirmed','checked_in');
   if e.capacity is not null and n>=e.capacity then raise exception 'event full'; end if;
  end if;
  old_data=jsonb_build_object('status',r.status); recipient=r.user_id;
  update public.event_registrations set status=decision::public.registration_status,pass_token=case when decision='confirmed' then replace(gen_random_uuid()::text,'-','')||replace(gen_random_uuid()::text,'-','') else null end where id=target;
  new_data=jsonb_build_object('status',decision,'reason',reason);
 when 'review' then
  if not private.has_permission('reviews.moderate') then raise exception 'forbidden' using errcode='42501'; end if;
  if decision not in ('approved','rejected','under_review') then raise exception 'invalid transition'; end if;
  select to_jsonb(v),v.user_id into old_data,recipient from public.reviews v where id=target for update;
  if old_data is null then raise exception 'not found'; end if;
  update public.reviews set moderation=decision::public.review_moderation_status where id=target;
  new_data=jsonb_build_object('moderation',decision,'reason',reason);
 when 'startup' then
  if not private.has_permission('directory.manage') then raise exception 'forbidden' using errcode='42501'; end if;
  if decision not in ('published','archived','pending') then raise exception 'invalid transition'; end if;
  select to_jsonb(d),d.user_id into old_data,recipient from public.directory_startups d where id=target for update;
  if old_data is null then raise exception 'not found'; end if;
  if decision='published' and not exists(select 1 from public.profiles where id=recipient and consent->>'directoryParticipation'='true') then raise exception 'directory consent required'; end if;
  update public.directory_startups set status=decision::public.publication_status where id=target;
  new_data=jsonb_build_object('status',decision,'reason',reason);
 when 'consultation' then
  if not private.has_permission('consultations.manage') then raise exception 'forbidden' using errcode='42501'; end if;
  select to_jsonb(q) into old_data from public.consultation_submissions q where id=target for update;
  if old_data is null then raise exception 'not found'; end if;
  if not ((old_data->>'status'='submitted' and decision in ('under_review','declined','cancelled')) or (old_data->>'status'='under_review' and decision in ('approved','more_info_required','declined','cancelled')) or (old_data->>'status'='more_info_required' and decision in ('under_review','cancelled')) or (old_data->>'status'='approved' and decision in ('scheduled','cancelled')) or (old_data->>'status'='scheduled' and decision in ('completed','cancelled'))) then raise exception 'invalid transition'; end if;
  update public.consultation_submissions set status=decision::public.consultation_status where id=target;
  new_data=jsonb_build_object('status',decision,'reason',reason);
 else raise exception 'unsupported operation'; end case;
 perform private.record_operation(kind||'.'||decision,kind,target,old_data,new_data,recipient);
 return jsonb_build_object('ok',true,'status',decision);
end $function$;

-- 7. A declined membership application does not lock anybody out: the person can still open event passes and apply again.
create or replace function private.account_allowed()
returns boolean
language sql
stable security definer
set search_path to ''
as $function$
 select exists(select 1 from auth.users where id=auth.uid() and email_confirmed_at is not null)
 and not exists(select 1 from public.memberships where user_id=auth.uid() and status in ('suspended','revoked'));
$function$;

-- 8. Requests for a consultation. The form lets people write a name of up to 100 characters, the function took only 80.
create or replace function public.submit_consultation(p_full_name text, p_startup text, p_whatsapp text, p_email text, p_challenge text)
returns text
language plpgsql
set search_path to ''
as $function$
declare
  ref uuid;
begin
  if length(trim(p_full_name)) not between 2 and 100 or length(trim(p_startup)) not between 2 and 120
     or p_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' or p_whatsapp !~ '^\+?[0-9][0-9 -]{7,16}$'
     or length(p_challenge) not between 20 and 1200 then
    raise exception 'invalid submission';
  end if;
  -- The same request sent twice within a day is stored once.
  perform pg_advisory_xact_lock(hashtextextended(lower(trim(p_email)) || p_challenge, 0));
  select id into ref from public.consultation_submissions
    where lower(email) = lower(trim(p_email)) and challenge = p_challenge and created_at > now() - interval '1 day'
    order by created_at limit 1;
  if ref is null then
    insert into public.consultation_submissions (full_name, startup, whatsapp, email, challenge, consent)
    values (trim(p_full_name), trim(p_startup), regexp_replace(p_whatsapp, '[ -]', '', 'g'), lower(trim(p_email)), p_challenge, true)
    returning id into ref;
  end if;
  return 'CON-' || ref;
end $function$;


-- 9. An event that is hidden from the website still takes place for everybody who has a pass. Scanning a pass, checking in
--    by hand, sending the pass again and the reminder all refused such an event.
create or replace function private.event_takes_place(e public.events)
returns boolean
language sql
stable
set search_path to ''
as $function$ select e.status in ('published', 'archived') and e.cancelled_at is null $function$;

CREATE OR REPLACE FUNCTION private.check_in(event uuid, token text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare r public.event_registrations; e public.events; previous timestamptz;
begin
  if not private.has_permission('attendance.scan') then raise exception 'forbidden' using errcode='42501'; end if;
  if not private.has_permission('events.update') and not exists(select 1 from public.event_staff where event_id=event and user_id=auth.uid()) then raise exception 'event assignment required' using errcode='42501'; end if;
  if length(token)<>64 then return jsonb_build_object('status','invalid'); end if;
  select * into e from public.events where id=event for update;
  select * into r from public.event_registrations where pass_token=token for update;
  if not found then return jsonb_build_object('status','invalid'); end if;
  if r.event_id<>event then return jsonb_build_object('status','wrong_event'); end if;
  if not private.event_takes_place(e) or now()>e.ends_at then return jsonb_build_object('status','revoked'); end if;
  -- Non-members may hold paid event passes, but a member whose membership was
  -- suspended or revoked must still be refused entry.
  if exists(select 1 from public.memberships where user_id=r.user_id and status in ('suspended','revoked')) then return jsonb_build_object('status','revoked'); end if;
  select checked_in_at into previous from public.attendance_checkins where registration_id=r.id;
  if found then return jsonb_build_object('status','already','checkedInAt',previous); end if;
  if r.status<>'confirmed' then return jsonb_build_object('status','pending'); end if;
  if e.admission='paid' and r.payment<>'paid' then return jsonb_build_object('status','payment'); end if;
  insert into public.attendance_checkins(registration_id,event_id,staff_id) values(r.id,event,auth.uid());
  update public.event_registrations set status='checked_in',attendance='checked_in' where id=r.id;
  perform private.record_operation('attendance.checked_in','registration',r.id,jsonb_build_object('status',r.status),jsonb_build_object('status','checked_in'),r.user_id);
  return jsonb_build_object('status','valid','reference',r.reference,'name',coalesce(nullif(btrim(r.attendee_name),''),(select display_name from public.profiles where id=r.user_id)));
end $function$;

CREATE OR REPLACE FUNCTION private.manual_check_in(registration uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  r public.event_registrations;
  e public.events;
  previous timestamptz;
begin
  if not private.has_permission('attendance.scan') then
    raise exception 'forbidden' using errcode='42501';
  end if;

  select * into r
  from public.event_registrations
  where id=registration
  for update;
  if not found then return jsonb_build_object('status','invalid'); end if;

  select * into e from public.events where id=r.event_id for update;
  if not found then return jsonb_build_object('status','invalid'); end if;

  if not private.has_permission('events.update') and not exists(
    select 1 from public.event_staff
    where event_id=r.event_id and user_id=auth.uid()
  ) then
    raise exception 'event assignment required' using errcode='42501';
  end if;

  if not private.event_takes_place(e) then return jsonb_build_object('status','revoked'); end if;
  if exists(
    select 1 from public.memberships
    where user_id=r.user_id and status in ('suspended','revoked')
  ) then return jsonb_build_object('status','revoked'); end if;

  select checked_in_at into previous
  from public.attendance_checkins
  where registration_id=r.id;
  if found then
    return jsonb_build_object('status','already','checkedInAt',previous);
  end if;

  if r.status<>'confirmed' then return jsonb_build_object('status','pending'); end if;
  if e.admission='paid' and r.payment<>'paid' then return jsonb_build_object('status','payment'); end if;

  insert into public.attendance_checkins(registration_id,event_id,staff_id)
  values(r.id,r.event_id,auth.uid());
  update public.event_registrations
  set status='checked_in',attendance='checked_in'
  where id=r.id;
  perform private.record_operation(
    'attendance.checked_in',
    'registration',
    r.id,
    jsonb_build_object('status',r.status,'attendance',r.attendance),
    jsonb_build_object('status','checked_in','attendance','checked_in','method','manual'),
    r.user_id
  );
  return jsonb_build_object(
    'status','valid',
    'reference',r.reference,
    'name',coalesce(r.attendee_name,(select display_name from public.profiles where id=r.user_id))
  );
end $function$;

CREATE OR REPLACE FUNCTION public.csc_attendee_self_check_in(p_pass_token text, p_verified_email text DEFAULT NULL::text, p_method text DEFAULT 'attendee_self_qr_upload'::text, p_ip text DEFAULT NULL::text, p_user_agent text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_reg public.event_registrations;
  v_event public.events;
  v_existing_checkin public.attendance_checkins;
  v_checkin_id uuid;
  v_already_checked_in boolean := false;
begin
  if p_pass_token is null or length(trim(p_pass_token)) < 16 then
    return jsonb_build_object('ok', false, 'status', 'invalid', 'error', 'Invalid pass token provided.');
  end if;

  -- 1. Lock and validate registration row
  select * into v_reg
  from public.event_registrations
  where pass_token = trim(p_pass_token)
  for update;

  if not found then
    return jsonb_build_object('ok', false, 'status', 'invalid', 'error', 'Invalid event pass.');
  end if;

  -- 2. Validate event
  select * into v_event
  from public.events
  where id = v_reg.event_id;

  if not found or not private.event_takes_place(v_event) then
    return jsonb_build_object('ok', false, 'status', 'revoked', 'error', 'Event is not published or active.');
  end if;

  if v_event.ends_at is not null and now() > v_event.ends_at then
    return jsonb_build_object('ok', false, 'status', 'expired', 'error', 'Event has already concluded.');
  end if;

  -- 3. Validate payment and confirmation
  if v_event.admission = 'paid' and v_reg.payment <> 'paid' then
    return jsonb_build_object('ok', false, 'status', 'payment', 'error', 'Payment incomplete for this registration.');
  end if;

  if v_reg.status not in ('confirmed', 'checked_in') then
    return jsonb_build_object('ok', false, 'status', 'pending', 'error', 'Registration is pending confirmation.');
  end if;

  -- 4. Check for existing attendance checkin (idempotency)
  select * into v_existing_checkin
  from public.attendance_checkins
  where registration_id = v_reg.id;

  if found then
    v_already_checked_in := true;
    v_checkin_id := v_existing_checkin.id;
  else
    -- 5. Record new atomic check-in
    insert into public.attendance_checkins (
      registration_id,
      event_id,
      staff_id,
      checkin_method,
      attendee_email,
      ip_address,
      user_agent,
      checked_in_at
    ) values (
      v_reg.id,
      v_reg.event_id,
      null,
      coalesce(p_method, 'attendee_self_qr_upload'),
      coalesce(p_verified_email, v_reg.source_email),
      p_ip,
      p_user_agent,
      clock_timestamp()
    )
    returning id into v_checkin_id;

    -- Update registration status to checked_in
    update public.event_registrations
    set status = 'checked_in',
        attendance = 'checked_in'
    where id = v_reg.id;
  end if;

  return jsonb_build_object(
    'ok', true,
    'status', 'valid',
    'registration_id', v_reg.id,
    'event_id', v_reg.event_id,
    'event_title', v_event.title,
    'attendee_name', v_reg.attendee_name,
    'reference', v_reg.reference,
    'source_email', v_reg.source_email,
    'already_checked_in', v_already_checked_in,
    'checkin_id', v_checkin_id
  );
end $function$;

CREATE OR REPLACE FUNCTION public.csc_resend_event_pass(p_registration_id uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  r public.event_registrations;
  e public.events;
  v_email text;
  v_name text;
begin
  if not (
    current_user in ('postgres', 'service_role', 'supabase_admin')
    or private.has_permission('registrations.approve')
    or private.has_permission('payments.verify')
  ) then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  select * into r from public.event_registrations where id = p_registration_id;
  if not found or r.status not in ('confirmed', 'checked_in') or r.pass_token is null then
    return false;
  end if;

  select * into e from public.events where id = r.event_id;
  if not found or not private.event_takes_place(e) then
    return false;
  end if;

  v_email := coalesce(
    r.source_email,
    (select email from public.paid_event_registrations where id = r.paid_registration_id),
    (select email from public.event_payment_orders where paid_registration_id = r.paid_registration_id)
  );

  v_name := coalesce(
    r.attendee_name,
    (select full_name from public.paid_event_registrations where id = r.paid_registration_id),
    'Attendee'
  );

  perform private.enqueue_email(
    'EventConfirmed',
    'event_registrations',
    r.id,
    r.user_id,
    v_email,
    jsonb_build_object(
      'status', 'confirmed',
      'reference', r.reference,
      'eventTitle', e.title,
      'name', v_name
    ),
    false,
    'resend:' || gen_random_uuid()::text
  );
  return true;
end $function$;

CREATE OR REPLACE FUNCTION public.csc_schedule_event_reminders()
 RETURNS integer
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare r record; scheduled integer = 0; inserted integer;
begin
  for r in
    select reg.id, reg.user_id, reg.reference, reg.source_email, e.id as event_id, e.title, e.starts_at, e.venue
    from public.event_registrations reg
    join public.events e on e.id = reg.event_id
    left join public.memberships m
      on m.user_id = reg.user_id and m.status = 'active' and (m.expires_at is null or m.expires_at > now())
    where reg.status = 'confirmed'
      and private.event_takes_place(e)
      and e.starts_at > now()
      and e.starts_at <= now() + interval '25 hours'
      and (m.user_id is not null or nullif(btrim(reg.source_email), '') is not null)
  loop
    insert into public.notifications(
      type, template_key, channel, recipient, recipient_user_id, audience,
      related_record_type, related_record_id, payload, dedupe_key, available_at
    ) values (
      'EventReminder', 'EventReminder', 'email', nullif(btrim(r.source_email), ''), r.user_id, 'member',
      'event_registrations', r.id,
      jsonb_build_object('reference', r.reference, 'eventTitle', r.title, 'startsAt', r.starts_at, 'venue', r.venue),
      'EventReminder:' || r.id || ':' || r.starts_at,
      greatest(now(), r.starts_at - interval '24 hours')
    ) on conflict (dedupe_key) do nothing;
    get diagnostics inserted = row_count;
    scheduled = scheduled + inserted;
  end loop;
  return scheduled;
end $function$;

-- 10. The rating request after an event also goes to guests who booked without an account. Only accounts got it.
create or replace function public.csc_schedule_event_review_requests()
returns integer
language plpgsql
set search_path to ''
as $function$
declare
  affected integer;
begin
  insert into public.notifications (type, template_key, channel, recipient, recipient_user_id, audience, related_record_type, related_record_id, payload, dedupe_key)
  select distinct on (e.id, coalesce(r.user_id::text, lower(r.source_email)))
    'EventReviewRequest', 'EventReviewRequest', 'email', nullif(btrim(r.source_email), ''), r.user_id, 'member', 'events', e.id,
    jsonb_strip_nulls(jsonb_build_object('eventTitle', e.title, 'endsAt', e.ends_at, 'name', nullif(btrim(r.attendee_name), ''),
      -- The number belongs to the person who booked. Everybody else on the booking gets the email only.
      'phone', case when b.member_registration_id = r.id then b.whatsapp end)),
    'EventReviewRequest:' || e.id || ':' || coalesce(r.user_id::text, md5(lower(r.source_email)))
  from public.events e
  join public.event_registrations r on r.event_id = e.id
  left join public.paid_event_registrations b on b.id = r.paid_registration_id
  where private.event_takes_place(e) and e.ends_at <= now() and e.ends_at >= now() - interval '7 days'
    and r.attendance = 'checked_in' and (r.user_id is not null or nullif(btrim(r.source_email), '') is not null)
    and not exists (select 1 from public.reviews v where v.event_id = e.id and v.user_id = r.user_id)
  order by e.id, coalesce(r.user_id::text, lower(r.source_email)), (b.member_registration_id = r.id) desc nulls last, r.created_at
  on conflict (dedupe_key) do nothing;
  get diagnostics affected = row_count;
  return affected;
end $function$;
