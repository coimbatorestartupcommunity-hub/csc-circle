-- Totals and public facts for the homepage and the About page. No personal data except what a member shows on the public CSC Profile.

create or replace function public.csc_community_numbers() returns table (members int, events int, guests int, cities int)
language sql stable security definer set search_path to '' as $$
  with held as (
    select e.id from public.events e where e.status = 'published' and e.cancelled_at is null and e.ends_at <= now()
  )
  select
    (select count(*)::int from public.memberships m where m.status = 'active'),
    (select count(*)::int from held),
    (select count(*)::int from public.event_registrations r join held on held.id = r.event_id where r.attendance = 'checked_in'),
    (select count(distinct lower(private.city_name(p.city)))::int from public.profiles p join public.memberships m on m.user_id = p.id and m.status = 'active' where nullif(btrim(p.city), '') is not null);
$$;

-- Members who show their photo on the public CSC Profile, the most complete profiles first.
create or replace function public.csc_member_faces(p_limit int default 12) returns table (member_id uuid, display_name text)
language sql stable security definer set search_path to '' as $$
  select d.member_id, d.display_name from private.directory_profiles d where d.has_photo
  order by (nullif(btrim(d.about_me), '') is not null)::int + (cardinality(d.can_help_with) > 0)::int + (cardinality(d.looking_for) > 0)::int + (d.startup_name is not null)::int desc, d.display_name
  limit greatest(1, least(coalesce(p_limit, 12), 24));
$$;

-- Events that took place, with the number of guests who were checked in and the story that belongs to them.
create or replace function public.csc_past_events(p_limit int default 3) returns table (id uuid, title text, slug text, starts_at timestamptz, online boolean, guests int, story text)
language sql stable security definer set search_path to '' as $$
  select e.id, e.title, e.slug, e.starts_at, e.format = 'online',
    (select count(*)::int from public.event_registrations r where r.event_id = e.id and r.attendance = 'checked_in'),
    (select c.slug from public.collaborations c where c.event_id = e.id and c.publication_status = 'published' order by c.published_at desc nulls last limit 1)
  from public.events e
  where e.status = 'published' and e.cancelled_at is null and e.ends_at <= now() and coalesce(e.settings ->> 'visibility', '') <> 'unlisted'
  order by e.starts_at desc limit greatest(1, least(coalesce(p_limit, 3), 12));
$$;

revoke all on function public.csc_community_numbers(), public.csc_member_faces(int), public.csc_past_events(int) from public;
grant execute on function public.csc_community_numbers(), public.csc_member_faces(int), public.csc_past_events(int) to anon, authenticated, service_role;

-- Confirmed dates that have no page of their own yet. Partners, prices and notes stay inside the team.
create or replace function public.csc_confirmed_dates() returns table (id uuid, title text, starts_at timestamptz, ends_at timestamptz, place text, online boolean)
language sql stable security definer set search_path to '' as $$
  select p.id, p.title, p.starts_at, p.ends_at, p.place, p.online from public.event_plans p
  where p.state = 'confirmed' and p.event_id is null and p.starts_at > now() order by p.starts_at limit 24;
$$;
revoke all on function public.csc_confirmed_dates() from public;
grant execute on function public.csc_confirmed_dates() to anon, authenticated, service_role;
