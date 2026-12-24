-- Deleting an event removes everything that belongs to it in one step, or nothing at all.
-- An event that has taken money cannot be deleted: its payments, passes and expenses belong to the financial report.
create or replace function public.csc_delete_event(target uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_slug text;
  v_bookings uuid[];
begin
  select e.slug into v_slug from public.events e where e.id = target for update;
  if not found then
    raise exception 'event not found';
  end if;

  if exists (select 1 from public.event_payment_orders o where o.event_id = target and o.status not in ('pending', 'expired', 'failed', 'cancelled'))
    or exists (select 1 from public.paid_event_registrations p where p.event_id = target and p.total_amount_paid > 0)
    or exists (select 1 from public.payments p join public.event_registrations r on r.id = p.registration_id where r.event_id = target)
    or exists (select 1 from public.event_expenses x where x.event_id = target)
  then
    raise exception 'event has payments';
  end if;

  select array_agg(b.id) into v_bookings
    from (
      select r.id from public.event_registrations r where r.event_id = target
      union all
      select p.id from public.paid_event_registrations p where p.event_id = target
    ) b;

  -- Emails about this event that have not been sent yet.
  update public.notifications n
     set status = 'superseded'
   where n.status in ('queued', 'retrying', 'failed_retryable', 'held')
     and (n.related_record_id = target or n.related_record_id = any (v_bookings));

  delete from public.community_updates where related_event_id = target;
  delete from public.event_notices where event_id = target;
  delete from public.attendance_checkins where event_id = target;
  delete from public.event_staff where event_id = target;
  delete from public.event_payment_orders where event_id = target;
  delete from public.event_registrations where event_id = target;
  delete from public.paid_event_registrations where event_id = target;
  delete from public.events where id = target;
  return v_slug;
end
$$;

revoke all on function public.csc_delete_event(uuid) from public, anon, authenticated;
grant execute on function public.csc_delete_event(uuid) to service_role;
