-- People who answered the member survey appear in the Founder Directory. What their public CSC Profile shows appears at once.
-- What only the survey knows appears after the person has said yes.
alter table public.csc_members
  add column directory_choice text check (directory_choice in ('yes', 'no')),
  add column directory_choice_at timestamptz,
  -- The text for the card, when the person changed it before saying yes.
  add column directory_text text check (char_length(directory_text) <= 400),
  add column directory_approved_at timestamptz,
  add column directory_hidden boolean not null default false,
  add column directory_asked_at timestamptz,
  add column directory_asked_times smallint not null default 0,
  add column directory_token uuid not null default gen_random_uuid();
create unique index csc_members_directory_token on public.csc_members (directory_token);

-- The community lead has approved everybody who answered before today. Later answers wait for an approval in the admin area.
update public.csc_members set directory_approved_at = now();

-- One row for each person, with the newest answers. Only the server may read this.
create or replace function public.csc_survey_people() returns table (
  id uuid, shown boolean, member_id uuid, name text, has_photo boolean, designation text, category text, city text, business text,
  industry text, stage text, about text, website text, choice text, choice_at timestamptz, approved boolean, hidden boolean,
  asked_at timestamptz, asked_times int, own_listing boolean, has_account boolean, email text, full_name text, survey_business text,
  survey_industry text, survey_about text, survey_city text, answered_at timestamptz, token uuid)
language sql stable security definer set search_path to '' as $$
  with latest as (
    select distinct on (lower(btrim(s.email))) s.* from public.csc_members s order by lower(btrim(s.email)), s.created_at desc
  ), person as (
    select l.*, a.id as account_id,
      case when l.industry_sector = 'Other' then coalesce(nullif(btrim(l.industry_other), ''), 'Other') else l.industry_sector end as sector,
      coalesce(l.directory_choice = 'yes', false) as agreed,
      exists (select 1 from public.directory_startups d where d.user_id = a.id and d.status = 'published') as listed
    from latest l
    left join lateral (
      select p.id from public.profiles p
      where lower(p.email) = lower(btrim(l.email))
         or (length(regexp_replace(l.contact_number, '\D', '', 'g')) >= 10
             and right(regexp_replace(coalesce(p.whatsapp, ''), '\D', '', 'g'), 10) = right(regexp_replace(l.contact_number, '\D', '', 'g'), 10))
      order by (lower(p.email) = lower(btrim(l.email))) desc limit 1
    ) a on true
  )
  select p.id,
    p.directory_approved_at is not null and not p.directory_hidden and p.directory_choice is distinct from 'no' and not p.listed and (d.member_id is not null or p.agreed),
    d.member_id, coalesce(d.display_name, btrim(p.full_name)), coalesce(d.has_photo, false), nullif(d.designation, ''),
    case when p.agreed then p.member_category end,
    coalesce(d.city, case when p.agreed then private.city_name(p.city) end),
    case when p.agreed then btrim(p.business_or_idea_name) else d.startup_name end,
    case when p.agreed then p.sector else d.startup_industry end,
    case when p.agreed then p.current_stage end,
    case when p.agreed then coalesce(nullif(btrim(p.directory_text), ''), btrim(p.description)) end,
    case when p.agreed then p.website_url end,
    p.directory_choice, p.directory_choice_at, p.directory_approved_at is not null, p.directory_hidden, p.directory_asked_at,
    p.directory_asked_times::int, p.listed, p.account_id is not null, btrim(p.email), btrim(p.full_name), btrim(p.business_or_idea_name),
    p.sector, coalesce(nullif(btrim(p.directory_text), ''), btrim(p.description)), private.city_name(p.city), p.created_at, p.directory_token
  from person p left join private.directory_profiles d on d.member_id = p.account_id
  order by p.agreed desc, coalesce(d.has_photo, false) desc, coalesce(d.display_name, p.full_name);
$$;
revoke all on function public.csc_survey_people() from public, anon, authenticated;
grant execute on function public.csc_survey_people() to service_role;
