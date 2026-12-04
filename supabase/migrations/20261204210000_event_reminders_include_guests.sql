-- Event reminders previously reached only active members (join on memberships). Guests who book and pay
-- for an event (for example the Women Entrepreneurs Networking Meet) have no membership, so they never
-- got a reminder. This version covers every confirmed registration that can be reached: an active member,
-- or any attendee with an email on the registration. The dedupe key is unchanged, so reminders already
-- queued are not duplicated.
begin;

create or replace function public.csc_schedule_event_reminders() returns integer
language plpgsql security invoker set search_path = '' as $$
declare r record; scheduled integer = 0; inserted integer;
begin
  for r in
    select reg.id, reg.user_id, reg.reference, reg.source_email, e.id as event_id, e.title, e.starts_at, e.venue
    from public.event_registrations reg
    join public.events e on e.id = reg.event_id
    left join public.memberships m
      on m.user_id = reg.user_id and m.status = 'active' and (m.expires_at is null or m.expires_at > now())
    where reg.status = 'confirmed'
      and e.status = 'published'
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
end $$;

revoke all on function public.csc_schedule_event_reminders() from public, anon, authenticated;
grant execute on function public.csc_schedule_event_reminders() to service_role;

commit;
