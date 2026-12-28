-- Only people who took part may review an event or a collaboration. The website asks the same function that protects the table,
-- so that nobody sees a form which the database then refuses.

-- Took part: checked in. When nobody was checked in at an event, a confirmed place counts.
create or replace function private.took_part(p_user uuid, p_event uuid) returns boolean
language sql stable security definer set search_path to '' as $$
  select exists (
    select 1 from public.event_registrations r
    where r.event_id = p_event and r.user_id = p_user and r.status in ('confirmed', 'checked_in')
      and (r.attendance = 'checked_in' or not exists (
        select 1 from public.event_registrations x where x.event_id = p_event and x.attendance = 'checked_in'))
  );
$$;
revoke all on function private.took_part(uuid, uuid) from public, anon, authenticated;

-- What the signed-in person took part in, and whether the review is already written.
create or replace function public.csc_my_activities() returns table (kind text, id uuid, title text, reviewed boolean)
language sql stable security definer set search_path to '' as $$
  with mine as (
    select e.id, e.title, e.ends_at from public.events e
    where auth.uid() is not null and e.status = 'published' and e.cancelled_at is null
      and (e.ends_at <= now() or e.registration_state = 'completed') and private.took_part(auth.uid(), e.id)
  ), activities as (
    select 'event' as kind, m.id, m.title, m.ends_at from mine m
    union all
    select 'collaboration', c.id, c.title, m.ends_at from public.collaborations c join mine m on m.id = c.event_id
    where c.status = 'completed' and c.publication_status = 'published'
  )
  select a.kind, a.id, a.title, exists (
    select 1 from public.reviews v where v.user_id = auth.uid() and v.kind = a.kind
      and a.id = case a.kind when 'event' then v.event_id else v.collaboration_id end)
  from activities a order by a.ends_at desc, a.kind desc;
$$;
revoke all on function public.csc_my_activities() from public, anon;
grant execute on function public.csc_my_activities() to authenticated;

create or replace function private.validate_event_review() returns trigger
language plpgsql security definer set search_path to '' as $$
begin
  if new.kind = 'collaboration' and not exists (
    select 1 from public.collaborations c where c.id = new.collaboration_id and c.status = 'completed'
      and c.publication_status = 'published' and c.event_id is not null and private.took_part(new.user_id, c.event_id)
  ) then raise exception 'Only guests of a completed collaboration can review it' using errcode = '23514'; end if;
  if new.kind = 'event' and not exists (
    select 1 from public.events e where e.id = new.event_id and e.status = 'published' and e.cancelled_at is null
      and (e.ends_at <= now() or e.registration_state = 'completed') and private.took_part(new.user_id, e.id)
  ) then raise exception 'Only guests who took part can review an event' using errcode = '23514'; end if;
  return new;
end $$;

-- Moderating an older review must not fail because of the new rule: check only what a review belongs to.
drop trigger if exists event_review_eligibility on public.reviews;
create trigger event_review_eligibility before insert or update of user_id, kind, event_id, collaboration_id on public.reviews
  for each row execute function private.validate_event_review();
