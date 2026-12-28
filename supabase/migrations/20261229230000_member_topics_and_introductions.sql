-- What a member looks for and can help with, better search for the CSC Profiles page, and introductions at events.
create or replace function private.known_topics(p_topics text[])
returns boolean language sql immutable set search_path to '' as $$
  select p_topics <@ array['co_founder','customers','funding','technology','design','marketing','legal_finance','mentoring','suppliers','jobs']::text[] and cardinality(p_topics) <= 3;
$$;
revoke all on function private.known_topics(text[]) from public, anon;
grant execute on function private.known_topics(text[]) to authenticated, service_role;

alter table public.profiles
  add column if not exists looking_for text[] not null default '{}' check (private.known_topics(looking_for)),
  add column if not exists can_help_with text[] not null default '{}' check (private.known_topics(can_help_with));
grant update (looking_for, can_help_with) on public.profiles to authenticated;

-- "COIMBATORE", "coimbatore " and "Coimbatore" are one city, and so are the spellings of Tiruppur.
create or replace function private.city_name(p_city text)
returns text language sql immutable set search_path to '' as $$
  select case
    when nullif(btrim(p_city), '') is null then null
    when lower(btrim(p_city)) in ('tiruppur', 'tirupur', 'tirrupur', 'tirruppur', 'thiruppur', 'thirupur') then 'Tiruppur'
    when lower(btrim(p_city)) in ('coimbatore', 'kovai', 'cbe') then 'Coimbatore'
    when lower(btrim(p_city)) in ('bangalore', 'bengaluru') then 'Bengaluru'
    when btrim(p_city) in (upper(btrim(p_city)), lower(btrim(p_city))) then initcap(lower(btrim(p_city)))
    else btrim(p_city) end;
$$;
revoke all on function private.city_name(text) from public, anon, authenticated;

create or replace view private.directory_profiles as
select
  p.id as member_id,
  coalesce(nullif(trim(p.display_name), ''), nullif(trim(p.full_name), '')) as display_name,
  case when private.directory_shows(p.consent, 'showCityToMembers') then private.city_name(p.city) end as city,
  case when private.directory_shows(p.consent, 'showProfessionalRoleToMembers')
    then coalesce(nullif(p.designations[1]::text, ''), claim.designation::text, '') else '' end as designation,
  case when private.directory_shows(p.consent, 'showAboutMeToMembers') then p.about_me end as about_me,
  case when private.directory_shows(p.consent, 'showSkillsToMembers') then p.skills else '{}'::text[] end as skills,
  case when private.directory_shows(p.consent, 'showStartupAffiliationsToMembers')
    then coalesce(startup.name, nullif(trim(claim.startup_affiliation), '')) end as startup_name,
  case when private.directory_shows(p.consent, 'showStartupAffiliationsToMembers') then startup.website end as startup_website,
  case when private.directory_shows(p.consent, 'showStartupAffiliationsToMembers') then startup.industry end as startup_industry,
  case when coalesce((p.consent ->> 'shareWhatsappWithMembers')::boolean, false) then p.whatsapp end as whatsapp,
  private.directory_shows(p.consent, 'showProfilePhotoToMembers')
    and (p.portrait_path is not null
      or nullif(trim(coalesce(p.avatar_url, u.raw_user_meta_data ->> 'avatar_url', u.raw_user_meta_data ->> 'picture', '')), '') is not null) as has_photo,
  m.member_number,
  m.status::text as membership_status,
  p.looking_for,
  p.can_help_with,
  case when private.directory_shows(p.consent, 'showStartupAffiliationsToMembers') then startup.slug end as startup_slug
from public.profiles p
join public.memberships m on m.user_id = p.id and m.status = 'active'
left join auth.users u on u.id = p.id
left join lateral (
  select d.name, d.website, d.industry, d.slug
    from public.directory_startups d
   where d.user_id = p.id and d.status = 'published'
   order by d.updated_at desc
   limit 1
) startup on true
left join lateral (
  select mc.designation, mc.startup_affiliation
    from public.membership_claims mc
   where mc.user_id = p.id
   order by mc.submitted_at desc
   limit 1
) claim on true
where private.member_directory_eligible(p.id)
  and private.directory_shows(p.consent, 'communityProfileVisible')
  and coalesce(nullif(trim(p.display_name), ''), nullif(trim(p.full_name), '')) is not null;
revoke all on private.directory_profiles from public, anon, authenticated;

-- The list can be narrowed down in the database, so a filter also finds members that are not on the screen yet.
drop function if exists public.list_discoverable_members(text, integer, integer);
create function public.list_discoverable_members(
  p_search text default ''::text, p_limit integer default 50, p_offset integer default 0,
  p_roles text[] default null, p_city text default '', p_industry text default '', p_skill text default '', p_looking_for text default '', p_can_help text default ''
)
returns table(member_id uuid, display_name text, city text, designation text, about_me text, skills text[], startup_name text, whatsapp text, has_photo boolean, member_number text, membership_status text,
  looking_for text[], can_help_with text[], startup_slug text, startup_industry text, total bigint)
language plpgsql
stable
security definer
set search_path to ''
as $$
declare
  v_query text := left(trim(coalesce(p_search, '')), 80);
begin
  return query
    select d.member_id, d.display_name, d.city, d.designation, d.about_me, d.skills, d.startup_name, d.whatsapp,
           d.has_photo, d.member_number, d.membership_status, d.looking_for, d.can_help_with, d.startup_slug, d.startup_industry, count(*) over ()
      from private.directory_profiles d
     -- Only what is shown can be searched, so a hidden city or skill cannot be guessed through the search box.
     where (v_query = ''
        or concat_ws(' ', d.display_name, d.city, d.member_number, d.designation, replace(d.designation, '_', ' '), d.startup_name,
             d.startup_industry, array_to_string(d.skills, ' '), d.about_me) ilike '%' || v_query || '%')
       and (p_roles is null or d.designation = any (p_roles))
       and (coalesce(p_city, '') = '' or d.city = p_city)
       and (coalesce(p_industry, '') = '' or lower(btrim(d.startup_industry)) = lower(btrim(p_industry)))
       and (coalesce(p_skill, '') = '' or exists (select 1 from unnest(d.skills) s where lower(btrim(s)) = lower(btrim(p_skill))))
       and (coalesce(p_looking_for, '') = '' or p_looking_for = any (d.looking_for))
       and (coalesce(p_can_help, '') = '' or p_can_help = any (d.can_help_with))
     -- Profiles that tell something about the person come first.
     order by (nullif(btrim(d.about_me), '') is not null)::int * 2 + (cardinality(d.can_help_with) > 0)::int * 2 + (cardinality(d.looking_for) > 0)::int * 2
              + (d.startup_name is not null)::int + (cardinality(coalesce(d.skills, '{}')) > 0)::int + d.has_photo::int + (d.city is not null)::int desc, d.display_name, d.member_id
     limit greatest(1, least(coalesce(p_limit, 50), 100))
    offset greatest(0, least(coalesce(p_offset, 0), 10000));
end;
$$;
revoke all on function public.list_discoverable_members(text, integer, integer, text[], text, text, text, text, text) from public, anon, authenticated;
grant execute on function public.list_discoverable_members(text, integer, integer, text[], text, text, text, text, text) to anon, authenticated, service_role;

drop function if exists public.get_discoverable_member(uuid);
create function public.get_discoverable_member(p_member_id uuid)
returns table(member_id uuid, display_name text, city text, designation text, about_me text, skills text[], startup_name text, whatsapp text, has_photo boolean, startup_website text, member_number text, membership_status text,
  looking_for text[], can_help_with text[], startup_slug text)
language sql
stable
security definer
set search_path to ''
as $$
  select d.member_id, d.display_name, d.city, d.designation, d.about_me, d.skills, d.startup_name, d.whatsapp,
         d.has_photo, d.startup_website, d.member_number, d.membership_status, d.looking_for, d.can_help_with, d.startup_slug
    from private.directory_profiles d
   where d.member_id = p_member_id;
$$;
revoke all on function public.get_discoverable_member(uuid) from public, anon, authenticated;
grant execute on function public.get_discoverable_member(uuid) to anon, authenticated, service_role;

-- The choices for the filters: only what at least one listed member shows.
create or replace function public.member_directory_filters()
returns jsonb
language sql
stable
security definer
set search_path to ''
as $$
  select jsonb_build_object(
    'cities', coalesce((select jsonb_agg(c.city order by c.n desc, c.city) from (select d.city, count(*) n from private.directory_profiles d where d.city is not null group by d.city limit 200) c), '[]'::jsonb),
    'industries', coalesce((select jsonb_agg(i.name order by i.name) from (select min(btrim(d.startup_industry)) as name from private.directory_profiles d where nullif(btrim(d.startup_industry), '') is not null group by lower(btrim(d.startup_industry)) limit 200) i), '[]'::jsonb),
    'skills', coalesce((select jsonb_agg(s.name order by s.name) from (select min(btrim(x)) as name from private.directory_profiles d, unnest(d.skills) x where nullif(btrim(x), '') is not null group by lower(btrim(x)) limit 200) s), '[]'::jsonb),
    'lookingFor', coalesce((select jsonb_agg(distinct x) from private.directory_profiles d, unnest(d.looking_for) x), '[]'::jsonb),
    'canHelpWith', coalesce((select jsonb_agg(distinct x) from private.directory_profiles d, unnest(d.can_help_with) x), '[]'::jsonb));
$$;
revoke all on function public.member_directory_filters() from public, anon, authenticated;
grant execute on function public.member_directory_filters() to service_role;

-- Guests who want to be introduced at an event. One row for each pass, only while the guest agrees.
create table if not exists public.event_introductions (
  registration_id uuid primary key references public.event_registrations(id) on delete cascade,
  event_id uuid not null references public.events(id) on delete cascade,
  looking_for text[] not null check (private.known_topics(looking_for) and cardinality(looking_for) >= 1),
  can_help_with text[] not null default '{}' check (private.known_topics(can_help_with)),
  agreed_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists event_introductions_event on public.event_introductions (event_id);
alter table public.event_introductions enable row level security;
revoke all on public.event_introductions from public, anon, authenticated;
grant select, insert, update, delete on public.event_introductions to service_role;
