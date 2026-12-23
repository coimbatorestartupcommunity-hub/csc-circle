-- Event changes and cancellations reach every registrant, by email and (from the app) on WhatsApp.
alter table public.events add column if not exists cancelled_at timestamptz;

-- 1. A change of title, date, time or venue. Hiding an event, showing it again, or editing a finished event is not a change
--    that registrants need to hear about.
create or replace function private.event_change_email()
returns trigger language plpgsql security definer set search_path to '' as $function$
declare r public.event_registrations; parent public.event_registrations; version text;
begin
  if new.starts_at=old.starts_at and new.ends_at=old.ends_at and new.venue is not distinct from old.venue
     and new.location is not distinct from old.location and new.title=old.title then return new; end if;
  if new.ends_at <= now() or new.cancelled_at is not null then return new; end if;
  version=md5(jsonb_build_array(new.title,new.starts_at,new.ends_at,new.venue,new.location,now())::text);
  for r in select * from public.event_registrations where event_id=new.id and status in ('confirmed','waitlisted','pending_review','pending_payment','payment_verification') loop
    -- Additional attendees booked with the same address as the main attendee get one message, not several.
    if r.source_parent_registration_id is not null then
      select * into parent from public.event_registrations where id=r.source_parent_registration_id;
      if found and parent.user_id is not distinct from r.user_id
         and lower(coalesce(parent.source_email,'')) = lower(coalesce(r.source_email,'')) then continue; end if;
    end if;
    perform private.enqueue_email('EventUpdated','event_registrations',r.id,r.user_id,r.source_email,
      jsonb_strip_nulls(jsonb_build_object('name',r.attendee_name,'reference',r.reference,'eventTitle',new.title,'eventCategory',new.category,
        'slug',new.slug,'startsAt',new.starts_at,'endsAt',new.ends_at,
        'previousStartsAt',case when new.starts_at<>old.starts_at then old.starts_at end,
        'venue',new.venue,'location',new.location,'admission',new.admission,
        'priceMinor',new.price_minor,'registrationState',new.registration_state,
        'scheduleOrVenueChanged',new.starts_at<>old.starts_at or new.ends_at<>old.ends_at
          or new.venue is distinct from old.venue or new.location is distinct from old.location)),false,version);
  end loop;
  return new;
end $function$;

-- 2. Status emails: a cancelled registration now carries the attendee's name and address (guests have no account),
--    and says whether the whole event was cancelled.
do $patch$
declare body text := pg_get_functiondef('private.status_email'::regproc);
        patched text;
begin
  if position('eventCancelled' in body) > 0 then return; end if;
  patched := replace(body, $a$'name',coalesce(r->>'full_name',profile_name)$a$, $b$'name',coalesce(r->>'full_name',r->>'attendee_name',profile_name)$b$);
  patched := replace(patched, $a$'startsAt',e.starts_at,'endsAt',e.ends_at,'venue',e.venue,$a$,
    $b$'eventCancelled',case when e.cancelled_at is not null then true end,'startsAt',e.starts_at,'endsAt',e.ends_at,'venue',e.venue,$b$);
  patched := replace(patched, $a$recipient,r->>'email',details$a$,
    $b$recipient,coalesce(r->>'email',case when template='EventCancelled' then r->>'source_email' end),details$b$);
  if position('eventCancelled' in patched) = 0 or position('attendee_name' in patched) = 0 or position('source_email' in patched) = 0 then
    raise exception 'private.status_email has changed; update this migration';
  end if;
  execute patched;
end $patch$;

-- 3. Cancel an event: taken off the site, every active registration cancelled, and each registrant notified by the
--    status trigger above. All in one transaction, so it either happens completely or not at all.
create or replace function public.csc_cancel_event(target uuid)
returns integer language plpgsql security definer set search_path to '' as $function$
declare e public.events; affected integer;
begin
  select * into e from public.events where id=target for update;
  if e.id is null then raise exception 'event not found'; end if;
  if e.cancelled_at is not null then raise exception 'event already cancelled'; end if;
  if e.ends_at <= now() then raise exception 'event already over'; end if;
  if e.status not in ('published','archived') then raise exception 'event not published'; end if;
  update public.events set cancelled_at=now(), status='archived' where id=target;
  update public.event_registrations set status='cancelled'
    where event_id=target and status in ('confirmed','waitlisted','pending_review','pending_payment','payment_verification');
  get diagnostics affected = row_count;
  return affected;
end $function$;
revoke all on function public.csc_cancel_event(uuid) from public, anon, authenticated;
grant execute on function public.csc_cancel_event(uuid) to service_role;

-- 4. A cancelled event cannot be put back on the site by mistake.
create or replace function private.guard_cancelled_event()
returns trigger language plpgsql set search_path to '' as $function$
begin
  if old.cancelled_at is not null and new.status='published' then raise exception 'event is cancelled'; end if;
  return new;
end $function$;
drop trigger if exists guard_cancelled_event on public.events;
create trigger guard_cancelled_event before update on public.events for each row execute function private.guard_cancelled_event();
