-- Team members get the new role "admin". It covers the daily work and lets them see everything, but downloads of
-- reports and member data, agreements, settings, administrator access, closing an event's finances and permanent
-- deletion stay with the one Super Admin. The same lists are in src/lib/admin/permissions.ts.

alter table public.admin_roles drop constraint if exists admin_roles_role_check;
alter table public.admin_roles add constraint admin_roles_role_check
  check (role in ('super_admin','admin','community_admin','event_manager','checkin_staff','finance_reviewer','content_manager','tech_admin'));

alter table public.admin_role_invitations drop constraint if exists admin_role_invitations_role_check;
alter table public.admin_role_invitations add constraint admin_role_invitations_role_check
  check (role in ('super_admin','admin','community_admin','event_manager','checkin_staff','finance_reviewer','content_manager','tech_admin'));

create or replace function private.has_permission(permission text)
returns boolean
language sql
stable security definer
set search_path to ''
as $function$
 select private.account_allowed() and exists (
  select 1 from public.admin_roles a where a.user_id=auth.uid() and (
   a.role='super_admin' or case a.role
    when 'admin' then permission=any(array['members.read','members.approve','members.suspend','directory.manage','events.create','events.update','events.publish','registrations.read','registrations.approve','attendance.scan','consultations.manage','payments.verify','reviews.moderate','content.manage','media.manage','notifications.manage','audit.read','settings.read'])
    when 'community_admin' then permission=any(array['members.read','members.approve','members.suspend','directory.manage','consultations.manage','reviews.moderate','registrations.read'])
    when 'event_manager' then permission=any(array['events.create','events.update','events.publish','registrations.read','registrations.approve','attendance.scan'])
    when 'checkin_staff' then permission='attendance.scan'
    when 'finance_reviewer' then permission=any(array['payments.verify','registrations.read'])
    when 'content_manager' then permission=any(array['content.manage','media.manage','reviews.moderate'])
    when 'tech_admin' then permission=any(array['audit.read','settings.read'])
    else false end));
$function$;

-- Notifications used to need the permission to give administrator access. They have their own now.
alter policy notif_admin_read on public.notifications using (private.has_permission('notifications.manage'));
alter policy notification_delivery_admin_read on public.notification_deliveries using (private.has_permission('notifications.manage'));

create or replace function private.retry_notification(job uuid, reason text, acknowledge_ambiguous boolean)
returns void
language plpgsql
security definer
set search_path to ''
as $function$
declare n public.notifications;
begin
 if not private.has_permission('notifications.manage') then raise exception 'forbidden' using errcode='42501'; end if;
 if length(trim(reason)) not between 5 and 500 then raise exception 'reason required'; end if;
 select * into n from public.notifications where id=job for update;
 if not found or n.status not in ('failed_retryable','failed_permanent') then raise exception 'not retryable'; end if;
 if (n.last_error='AMBIGUOUS_DELIVERY' or exists(select 1 from public.notification_deliveries where notification_id=job and status in ('attempting','ambiguous'))) and not acknowledge_ambiguous then raise exception 'manual mailbox reconciliation required'; end if;
 update public.notification_deliveries set status='failed_retryable' where notification_id=job and status<>'accepted';
 update public.notifications set status='queued',attempts=0,available_at=now(),last_error=null,lease_id=null,locked_until=null where id=job;
 insert into public.audit_logs(action,actor_id,target_type,target_id,after) values('notification.retry',auth.uid(),'notification',job::text,jsonb_build_object('reason',reason,'ambiguousAcknowledged',acknowledge_ambiguous));
end $function$;

-- Gives an administrator another role in one step. Full access can neither be given nor taken here.
create or replace function public.csc_set_admin_role(p_user_id uuid, p_role text)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  previous text[];
  actor_role text;
begin
  if auth.uid() is null or not private.has_permission('roles.manage') then
    raise exception 'permission denied' using errcode = '42501';
  end if;
  if p_user_id is null or p_role is null or p_role not in ('admin','community_admin','event_manager','checkin_staff','finance_reviewer','content_manager','tech_admin') then
    raise exception 'invalid role assignment' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(20261020, 1);
  select array_agg(role order by role) into previous from public.admin_roles where user_id = p_user_id;
  if previous is null then raise exception 'role assignment not found' using errcode = 'P0002'; end if;
  if 'super_admin' = any(previous) then raise exception 'full access cannot be changed here' using errcode = '23514'; end if;

  delete from public.admin_roles where user_id = p_user_id and role <> p_role;
  insert into public.admin_roles(user_id, role) values (p_user_id, p_role) on conflict (user_id, role) do nothing;
  select min(role) into actor_role from public.admin_roles where user_id = auth.uid();
  insert into public.audit_logs(action, actor_id, actor_role, target_type, target_id, before, after, correlation_id)
  values ('admin.role.changed', auth.uid(), actor_role, 'admin_role', p_user_id::text,
    jsonb_build_object('roles', to_jsonb(previous)), jsonb_build_object('role', p_role), gen_random_uuid()::text);
  return jsonb_build_object('ok', true, 'userId', p_user_id, 'role', p_role);
end;
$function$;

create or replace function public.csc_revoke_admin_role(p_user_id uuid, p_role text)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  removed_id uuid;
begin
  if auth.uid() is null or not private.has_permission('roles.manage') then
    raise exception 'permission denied' using errcode = '42501';
  end if;
  if p_user_id is null or p_role is null or p_role not in ('super_admin','admin','community_admin','event_manager','checkin_staff','finance_reviewer','content_manager','tech_admin') then
    raise exception 'invalid role assignment' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(20261020, 1);
  if p_role = 'super_admin' and (select count(*) from public.admin_roles where role = 'super_admin') <= 1 then
    raise exception 'last super admin cannot be revoked' using errcode = '23514';
  end if;

  delete from public.admin_roles where user_id = p_user_id and role = p_role returning id into removed_id;
  if removed_id is null then raise exception 'role assignment not found' using errcode = 'P0002'; end if;

  insert into public.audit_logs(action, actor_id, actor_role, target_type, target_id, before, after, correlation_id)
  values ('admin.role.revoked', auth.uid(), 'super_admin', 'admin_role', p_user_id::text,
    jsonb_build_object('role', p_role, 'assignmentId', removed_id),
    jsonb_build_object('role', p_role, 'status', 'revoked'), gen_random_uuid()::text);
  return jsonb_build_object('ok', true, 'userId', p_user_id, 'role', p_role);
end;
$function$;

revoke all on function public.csc_set_admin_role(uuid, text) from public, anon;
grant execute on function public.csc_set_admin_role(uuid, text) to authenticated;
revoke all on function public.csc_revoke_admin_role(uuid, text) from public, anon;
grant execute on function public.csc_revoke_admin_role(uuid, text) to authenticated;
