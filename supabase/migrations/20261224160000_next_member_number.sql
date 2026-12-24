-- The next member number always follows the highest number in use. The old counter had fallen behind the
-- automatic approvals, so approving an application by hand could pick a number that was already taken.
create or replace function public.next_member_number()
returns text
language plpgsql
volatile
set search_path = ''
as $$
declare
  v_next bigint;
begin
  -- One at a time, so two approvals can never get the same number.
  perform pg_advisory_xact_lock(hashtextextended('csc_member_number', 0));
  select coalesce(max(substring(m.member_number from '([0-9]+)$')::bigint), 0) + 1
    into v_next
    from public.memberships m
   where m.member_number ~ '^CSC-[0-9]{4}-[0-9]+$';
  return 'CSC-2026-' || lpad(v_next::text, 6, '0');
end
$$;

revoke execute on function public.next_member_number() from public, anon, authenticated;
grant execute on function public.next_member_number() to service_role;

drop sequence if exists public.member_number_seq;
