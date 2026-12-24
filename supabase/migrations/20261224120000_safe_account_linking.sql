-- Safe account linking.
--
-- An account may only be opened by something its owner has proved: a code sent to the account's own email address, or a
-- code sent on WhatsApp to a number that was confirmed on that account. Details that anybody can type (the public survey,
-- a membership claim, an unconfirmed number on a profile) never open an account.

-- One spelling for a phone number: digits only, with the country code. Ten digits mean an Indian number. Whole numbers are
-- compared, because a number from another country can end with the same ten digits as a member's number.
create or replace function private.phone_key(p_phone text)
returns text
language sql
immutable
set search_path to ''
as $$
  select case when length(d) = 10 then '91' || d else d end
  from (select regexp_replace(regexp_replace(coalesce(p_phone, ''), '\D', '', 'g'), '^0+', '') as d) s
$$;

-- Accounts that list a number, best match first: confirmed numbers, then accounts with a real email address, then the oldest.
create or replace function public.csc_accounts_for_phone(p_phone text)
returns table (account_id uuid, email text, full_name text, verified boolean, phone_only boolean)
language sql
stable
security definer
set search_path to ''
as $$
  with wanted as (
    select private.phone_key(p_phone) as k
  ), listed as (
    select p.id, coalesce(p.consent ->> 'phone_verified', '') = 'true' as verified, p.consent ->> 'phone_verified_at' as verified_at
      from public.profiles p, wanted
     where length(wanted.k) >= 11 and private.phone_key(p.whatsapp) = wanted.k
    union all
    select c.user_id, false, null
      from public.membership_claims c, wanted
     where length(wanted.k) >= 11 and private.phone_key(c.whatsapp) = wanted.k and c.status <> 'rejected'
  ), best as (
    select distinct on (listed.id) listed.id, listed.verified, listed.verified_at
      from listed
     order by listed.id, listed.verified desc
  )
  select u.id, u.email::text,
         coalesce(nullif(trim(p.full_name), ''), (
           select c.full_name from public.membership_claims c
            where c.user_id = u.id and c.status <> 'rejected' order by c.submitted_at desc limit 1)),
         b.verified, u.email ~ '^phone_[0-9]+@login\.csc\.internal$'
    from best b
    join auth.users u on u.id = b.id
    left join public.profiles p on p.id = u.id
   where u.email is not null and u.deleted_at is null
   order by b.verified desc, (u.email ~ '^phone_[0-9]+@login\.csc\.internal$'), b.verified_at desc nulls last, u.created_at
$$;

create or replace function public.csc_account_id_by_email(p_email text)
returns uuid
language sql
stable
security definer
set search_path to ''
as $$
  select id from auth.users where lower(email) = lower(trim(p_email)) and deleted_at is null order by created_at limit 1
$$;

-- Joins an account that was created by a WhatsApp sign-in (it has no email address of its own) to the member's email
-- account. Everything moves and the empty account is removed, or nothing changes at all.
create or replace function public.csc_join_phone_account(p_phone_account uuid, p_email_account uuid)
returns void
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_old_email text;
  v_new_email text;
  v_old public.profiles%rowtype;
  v_old_status text;
  v_new_status text;
begin
  if p_phone_account is null or p_email_account is null or p_phone_account = p_email_account then
    raise exception 'two different accounts are needed' using errcode = '22023';
  end if;
  select email into v_old_email from auth.users where id = p_phone_account for update;
  if v_old_email is null or v_old_email !~ '^phone_[0-9]+@login\.csc\.internal$' then
    raise exception 'only an account without an email address can be joined to another one' using errcode = '42501';
  end if;
  select email into v_new_email from auth.users where id = p_email_account;
  if v_new_email is null then
    raise exception 'account not found' using errcode = 'P0002';
  end if;
  if exists (select 1 from public.admin_roles where user_id = p_phone_account) then
    raise exception 'an account with an admin role is not joined automatically' using errcode = '42501';
  end if;

  -- One membership per account. Two real memberships are for the team to sort out, so that none is lost.
  select status::text into v_old_status from public.memberships where user_id = p_phone_account;
  select status::text into v_new_status from public.memberships where user_id = p_email_account;
  if coalesce(v_old_status, 'not_started') not in ('not_started', 'profile_incomplete')
     and coalesce(v_new_status, 'not_started') not in ('not_started', 'profile_incomplete') then
    raise exception 'both accounts have a membership' using errcode = 'CSC02';
  end if;

  insert into public.profiles (id, email) values (p_email_account, v_new_email) on conflict (id) do nothing;
  select * into v_old from public.profiles where id = p_phone_account;

  if v_old.id is not null then
    update public.profiles p
       set full_name = coalesce(nullif(trim(p.full_name), ''), nullif(v_old.full_name, 'CSC Member')),
           city = coalesce(nullif(trim(p.city), ''), v_old.city),
           designations = case when cardinality(p.designations) = 0 then v_old.designations else p.designations end,
           designation_other = coalesce(p.designation_other, v_old.designation_other),
           goals = case when cardinality(p.goals) = 0 then v_old.goals else p.goals end,
           skills = case when cardinality(p.skills) = 0 then v_old.skills else p.skills end,
           startup = coalesce(p.startup, v_old.startup),
           about_me = coalesce(nullif(p.about_me, ''), v_old.about_me)
     where p.id = p_email_account;
    if v_old.whatsapp is not null and coalesce(v_old.consent ->> 'phone_verified', '') = 'true' then
      update public.profiles
         set whatsapp = v_old.whatsapp,
             consent = consent || jsonb_build_object('phone_verified', true, 'phone_verified_at', v_old.consent ->> 'phone_verified_at')
       where id = p_email_account;
    end if;
  end if;

  if coalesce(v_old_status, 'not_started') not in ('not_started', 'profile_incomplete') then
    delete from public.memberships where user_id = p_email_account;
    update public.memberships set user_id = p_email_account where user_id = p_phone_account;
  end if;
  update public.membership_claims set user_id = p_email_account, linked_account_email = v_new_email
   where user_id = p_phone_account;

  update public.event_registrations set user_id = p_email_account where user_id = p_phone_account;
  update public.paid_event_registrations set user_id = p_email_account where user_id = p_phone_account;
  update public.event_payment_orders set user_id = p_email_account where user_id = p_phone_account;
  update public.directory_startups set user_id = p_email_account where user_id = p_phone_account;
  update public.directory_startup_private_details set user_id = p_email_account where user_id = p_phone_account;
  update public.directory_startup_revisions set submitted_by = p_email_account where submitted_by = p_phone_account;
  update public.consultations set user_id = p_email_account where user_id = p_phone_account;
  update public.digital_agreements set signed_user_id = p_email_account where signed_user_id = p_phone_account;
  update public.csc_agent_support_tickets set user_id = p_email_account where user_id = p_phone_account;
  update public.opportunities set created_by = p_email_account where created_by = p_phone_account;
  update public.notifications set recipient_user_id = p_email_account where recipient_user_id = p_phone_account;
  update private.member_resumes set user_id = p_email_account
   where user_id = p_phone_account
     and not exists (select 1 from private.member_resumes r where r.user_id = p_email_account);
  -- The same event can be reviewed once per person, so a second review of it stays behind and goes with the empty account.
  update public.reviews r set user_id = p_email_account
   where r.user_id = p_phone_account
     and not exists (
       select 1 from public.reviews x
        where x.user_id = p_email_account and x.kind = r.kind
          and x.event_id is not distinct from r.event_id
          and x.collaboration_id is not distinct from r.collaboration_id);

  delete from auth.users where id = p_phone_account;
end;
$$;

-- Records that a member proved a number with a WhatsApp code. The number then belongs to this account only.
create or replace function public.csc_confirm_phone(p_account uuid, p_phone text)
returns text
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_key text := private.phone_key(p_phone);
  v_other record;
  v_full_account boolean;
begin
  if length(v_key) < 11 then
    raise exception 'invalid phone number' using errcode = '22023';
  end if;
  -- An account without an email address is only a waiting room until its owner adds one. It does not take the number away
  -- from a member who typed it into a profile.
  select email !~ '^phone_[0-9]+@login\.csc\.internal$' into v_full_account from auth.users where id = p_account;
  for v_other in
    select p.id, u.email ~ '^phone_[0-9]+@login\.csc\.internal$' as phone_only,
           coalesce(p.consent ->> 'phone_verified', '') = 'true' as verified
      from public.profiles p join auth.users u on u.id = p.id
     where p.id <> p_account and private.phone_key(p.whatsapp) = v_key
  loop
    if v_other.phone_only and v_full_account then
      perform public.csc_join_phone_account(v_other.id, p_account);
    elsif v_full_account or v_other.verified then
      update public.profiles set whatsapp = null, consent = consent - 'phone_verified' - 'phone_verified_at' where id = v_other.id;
    end if;
  end loop;
  update public.profiles
     set whatsapp = v_key,
         consent = consent || jsonb_build_object(
           'phone_verified', true,
           'phone_verified_at', to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'))
   where id = p_account;
  if not found then
    raise exception 'member profile not found' using errcode = 'P0002';
  end if;
  return v_key;
end;
$$;

revoke all on function private.phone_key(text) from public, anon, authenticated;
revoke all on function public.csc_accounts_for_phone(text) from public, anon, authenticated;
revoke all on function public.csc_account_id_by_email(text) from public, anon, authenticated;
revoke all on function public.csc_join_phone_account(uuid, uuid) from public, anon, authenticated;
revoke all on function public.csc_confirm_phone(uuid, text) from public, anon, authenticated;
grant execute on function public.csc_accounts_for_phone(text) to service_role;
grant execute on function public.csc_account_id_by_email(text) to service_role;
grant execute on function public.csc_join_phone_account(uuid, uuid) to service_role;
grant execute on function public.csc_confirm_phone(uuid, text) to service_role;

-- "Verified" is decided by the server. When members change the number in their own profile it has to be confirmed again.
create or replace function private.protect_phone_verification()
returns trigger
language plpgsql
security definer
set search_path to ''
as $$
begin
  if coalesce(auth.jwt() ->> 'role', '') not in ('authenticated', 'anon') then
    return new;
  end if;
  if tg_op = 'INSERT' or private.phone_key(new.whatsapp) is distinct from private.phone_key(old.whatsapp) then
    new.consent := coalesce(new.consent, '{}'::jsonb) - 'phone_verified' - 'phone_verified_at';
  end if;
  return new;
end;
$$;
revoke all on function private.protect_phone_verification() from public, anon, authenticated;
drop trigger if exists protect_phone_verification on public.profiles;
create trigger protect_phone_verification before insert or update of whatsapp on public.profiles
  for each row execute function private.protect_phone_verification();

-- The profile and the membership claim always show the email address the member signs in with.
create or replace function private.copy_account_email()
returns trigger
language plpgsql
security definer
set search_path to ''
as $$
begin
  update public.profiles set email = new.email where id = new.id and email is distinct from new.email;
  update public.membership_claims set linked_account_email = new.email
   where user_id = new.id and linked_account_email is distinct from new.email;
  return new;
end;
$$;
revoke all on function private.copy_account_email() from public, anon, authenticated;
drop trigger if exists on_auth_user_email_changed on auth.users;
create trigger on_auth_user_email_changed after update of email on auth.users
  for each row when (new.email is not null and new.email is distinct from old.email)
  execute function private.copy_account_email();

-- A claim always carries the member's own sign-in address.
drop policy if exists claims_insert_own on public.membership_claims;
create policy claims_insert_own on public.membership_claims for insert
  with check (
    (select auth.uid()) = user_id
    and status = 'claim_submitted'::public.membership_status
    and declaration_accurate
    and lower(linked_account_email) = lower(coalesce((select auth.jwt()) ->> 'email', ''))
  );

-- An account without an email address of its own gets its messages in the app and on WhatsApp, not at the placeholder.
create or replace function private.enqueue_email(template text, kind text, target uuid, member uuid, address text, details jsonb, admin boolean default false, version text default ''::text)
returns void
language plpgsql
security definer
set search_path to ''
as $$
begin
  if coalesce(address, (select u.email from auth.users u where u.id = member)) ~ '^phone_[0-9]+@login\.csc\.internal$' then
    return;
  end if;
  insert into public.notifications(type,template_key,channel,recipient,recipient_user_id,audience,related_record_type,related_record_id,payload,dedupe_key)
  values(template,template,'email',address,member,case when admin then 'admin' else 'member' end,kind,target,details,
  template||':'||target||':'||case when admin then 'admin' else coalesce(member::text,lower(address),'member') end||':'||version)
  on conflict(dedupe_key) do nothing;
end;
$$;

-- Records that were already out of step.
update public.membership_claims c
   set linked_account_email = u.email
  from auth.users u
 where u.id = c.user_id and lower(c.linked_account_email) is distinct from lower(u.email)
   and u.email !~ '^phone_[0-9]+@login\.csc\.internal$';
update public.profiles
   set consent = consent - 'phone_verified' - 'phone_verified_at'
 where whatsapp is null and consent ? 'phone_verified';
