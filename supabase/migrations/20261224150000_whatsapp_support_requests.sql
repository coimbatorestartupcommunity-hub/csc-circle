-- WhatsApp support requests.
--
-- A person who asks for support has one open request. Everything they write about it, and every answer from the organising
-- team, is kept in that request until an administrator marks it as done or deletes it.
create unique index if not exists uq_agent_support_one_open
  on public.csc_agent_support_tickets (sender_phone) where status = 'open';

-- Saves a message in the person's open request, and opens a request when there is none.
create or replace function public.csc_save_support_message(p_phone text, p_text text default null)
returns uuid
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_id uuid;
  v_user uuid;
  v_text text := nullif(left(trim(coalesce(p_text, '')), 4000), '');
begin
  if nullif(trim(coalesce(p_phone, '')), '') is null then
    raise exception 'a sender is needed' using errcode = '22023';
  end if;
  -- The member's account, when the sender is a phone number that an account lists.
  if trim(p_phone) ~ '^[0-9]+$' then
    select a.account_id into v_user from public.csc_accounts_for_phone(trim(p_phone)) a limit 1;
  end if;
  insert into public.csc_agent_support_tickets as t (sender_phone, user_id, subject, summary)
  values (trim(p_phone), v_user, 'WhatsApp support request', '')
  on conflict (sender_phone) where status = 'open' do update set updated_at = now(), user_id = coalesce(t.user_id, excluded.user_id)
  returning t.id into v_id;
  if v_text is not null then
    update public.csc_agent_support_tickets
       set conversation_history = conversation_history || jsonb_build_array(jsonb_build_object('from', 'person', 'text', v_text, 'at', now())),
           summary = case when summary = '' then left(v_text, 300) else summary end,
           updated_at = now()
     where id = v_id;
  end if;
  return v_id;
end $$;

-- Adds the organising team's answer to a request. Returns false when the request no longer exists.
create or replace function public.csc_save_support_reply(p_request uuid, p_text text, p_by text, p_message uuid default null)
returns boolean
language plpgsql
security definer
set search_path to ''
as $$
begin
  update public.csc_agent_support_tickets
     set conversation_history = conversation_history || jsonb_build_array(jsonb_strip_nulls(jsonb_build_object(
           'from', 'team', 'text', left(trim(p_text), 4000), 'at', now(), 'by', nullif(trim(coalesce(p_by, '')), ''), 'message', p_message))),
         updated_at = now()
   where id = p_request;
  return found;
end $$;

revoke all on function public.csc_save_support_message(text, text) from public, anon, authenticated;
revoke all on function public.csc_save_support_reply(uuid, text, text, uuid) from public, anon, authenticated;
grant execute on function public.csc_save_support_message(text, text) to service_role;
grant execute on function public.csc_save_support_reply(uuid, text, text, uuid) to service_role;

-- Replaced by the functions above.
drop function if exists public.create_agent_support_ticket(text, text, text, text, jsonb, uuid);
