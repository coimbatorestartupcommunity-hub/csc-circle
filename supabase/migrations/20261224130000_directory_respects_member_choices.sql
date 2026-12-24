-- Active members are listed in the public Member Directory automatically. What a member switches off is now really
-- hidden there: the whole profile or a single detail. Nothing stored means "shown", as before; the WhatsApp number is
-- the one detail that is shown only after the member agreed.

create or replace function private.directory_shows(p_consent jsonb, p_key text)
returns boolean
language sql
immutable
set search_path to ''
as $$
  select coalesce((p_consent ->> p_key)::boolean, true);
$$;
revoke all on function private.directory_shows(jsonb, text) from public, anon, authenticated;

-- One definition for the list and for the page of a single member.
create or replace view private.directory_profiles as
select
  p.id as member_id,
  coalesce(nullif(trim(p.display_name), ''), nullif(trim(p.full_name), '')) as display_name,
  case when private.directory_shows(p.consent, 'showCityToMembers') then nullif(trim(p.city), '') end as city,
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
  m.status::text as membership_status
from public.profiles p
join public.memberships m on m.user_id = p.id and m.status = 'active'
left join auth.users u on u.id = p.id
left join lateral (
  select d.name, d.website, d.industry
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

create or replace function public.list_discoverable_members(p_search text default ''::text, p_limit integer default 50, p_offset integer default 0)
returns table(member_id uuid, display_name text, city text, designation text, about_me text, skills text[], startup_name text, whatsapp text, has_photo boolean, member_number text, membership_status text)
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
           d.has_photo, d.member_number, d.membership_status
      from private.directory_profiles d
     -- Only what is shown can be searched, so a hidden city or skill cannot be guessed through the search box.
     where v_query = ''
        or concat_ws(' ', d.display_name, d.city, d.member_number, d.designation, replace(d.designation, '_', ' '), d.startup_name,
             d.startup_industry, array_to_string(d.skills, ' '), d.about_me) ilike '%' || v_query || '%'
     order by d.display_name
     limit greatest(1, least(coalesce(p_limit, 50), 100))
    offset greatest(0, least(coalesce(p_offset, 0), 10000));
end;
$$;
revoke all on function public.list_discoverable_members(text, integer, integer) from public, anon, authenticated;
grant execute on function public.list_discoverable_members(text, integer, integer) to anon, authenticated, service_role;

create or replace function public.get_discoverable_member(p_member_id uuid)
returns table(member_id uuid, display_name text, city text, designation text, about_me text, skills text[], startup_name text, whatsapp text, has_photo boolean, startup_website text, member_number text, membership_status text)
language sql
stable
security definer
set search_path to ''
as $$
  select d.member_id, d.display_name, d.city, d.designation, d.about_me, d.skills, d.startup_name, d.whatsapp,
         d.has_photo, d.startup_website, d.member_number, d.membership_status
    from private.directory_profiles d
   where d.member_id = p_member_id;
$$;
revoke all on function public.get_discoverable_member(uuid) from public, anon, authenticated;
grant execute on function public.get_discoverable_member(uuid) to anon, authenticated, service_role;

-- The member's own view of these choices starts from the same rule: shown, unless switched off.
create or replace function public.get_member_profile_sharing_state()
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $$
declare v_user uuid := auth.uid(); v_profile public.profiles%rowtype; v_membership public.memberships%rowtype; v_reason text;
begin
  if v_user is null then raise exception 'authentication required' using errcode = '42501'; end if;
  select * into v_profile from public.profiles where id = v_user;
  select * into v_membership from public.memberships where user_id = v_user;
  if not found or v_profile.id is null then raise exception 'member profile unavailable' using errcode = 'P0002'; end if;
  v_reason := case
    when not exists (select 1 from auth.users u where u.id = v_user and u.email_confirmed_at is not null) then 'Please confirm your account email first.'
    when v_membership.status in ('claim_submitted', 'pending_verification', 'approved') then 'Your CSC membership is waiting for approval.'
    when v_membership.status = 'expired' or (v_membership.expires_at is not null and v_membership.expires_at <= now()) then 'Your CSC membership has expired.'
    when v_membership.status = 'revoked' then 'Your CSC membership has been revoked.'
    when v_membership.status = 'suspended' then 'Your CSC membership is suspended.'
    when v_membership.status <> 'active' then 'Your profile appears in the Member Directory when your CSC membership is active.'
    when v_membership.member_number is null or v_membership.issued_at is null or length(coalesce(v_membership.verification_token, '')) <> 64 then 'Your profile appears in the Member Directory when your CSC Digital ID has been issued.'
    when coalesce(nullif(btrim(v_profile.display_name), ''), nullif(btrim(v_profile.full_name), '')) is null then 'Please add your name to your profile first.'
    else null end;
  return jsonb_build_object(
    'eligible', private.member_directory_eligible(v_user), 'reason', v_reason,
    'membershipStatus', v_membership.status::text,
    -- Read by pages that were opened before the new sharing card was published.
    'digitalIdIssued', v_membership.member_number is not null and v_membership.issued_at is not null,
    'displayName', coalesce(nullif(btrim(v_profile.display_name), ''), v_profile.full_name), 'city', v_profile.city,
    'designation', coalesce(v_profile.designations[1]::text, ''), 'aboutMe', v_profile.about_me, 'skills', coalesce(v_profile.skills, '{}'::text[]),
    'hasPhoto', v_profile.portrait_path is not null or v_profile.avatar_url is not null,
    'sharingEnabled', private.directory_shows(v_profile.consent, 'communityProfileVisible'),
    'shareWhatsapp', coalesce((v_profile.consent ->> 'shareWhatsappWithMembers')::boolean, false),
    'showPhoto', private.directory_shows(v_profile.consent, 'showProfilePhotoToMembers'),
    'showCity', private.directory_shows(v_profile.consent, 'showCityToMembers'),
    'showRole', private.directory_shows(v_profile.consent, 'showProfessionalRoleToMembers'),
    'showAbout', private.directory_shows(v_profile.consent, 'showAboutMeToMembers'),
    'showSkills', private.directory_shows(v_profile.consent, 'showSkillsToMembers'),
    'showStartups', private.directory_shows(v_profile.consent, 'showStartupAffiliationsToMembers'));
end;
$$;
revoke all on function public.get_member_profile_sharing_state() from public, anon;
grant execute on function public.get_member_profile_sharing_state() to authenticated;
