-- These functions work with private records and are called by the server only.
revoke all on function public.submit_contact_inquiry(text, text, text, text, boolean, text, text, text, text, jsonb) from public, anon, authenticated;
grant execute on function public.submit_contact_inquiry(text, text, text, text, boolean, text, text, text, text, jsonb) to service_role;
revoke all on function public.csc_attendee_self_check_in(text, text, text, text, text) from public, anon, authenticated;
grant execute on function public.csc_attendee_self_check_in(text, text, text, text, text) to service_role;
revoke all on function public.create_agent_support_ticket(text, text, text, text, jsonb, uuid) from public, anon, authenticated;
grant execute on function public.create_agent_support_ticket(text, text, text, text, jsonb, uuid) to service_role;

-- Written for a background worker that no longer exists. Messages are sent directly, and membership claims are checked by
-- the site itself.
drop function if exists public.claim_whatsapp_outbox_batch(integer, integer);
drop function if exists public.update_whatsapp_outbox_status(uuid, text, text, text, text);
drop function if exists public.claim_agent_change_outbox_batch(integer);
drop function if exists public.update_agent_change_outbox_status(uuid, text, text);
drop function if exists public.csc_process_due_membership_claims();

-- From now on a new function is closed to visitors and members until a migration opens it for them.
alter default privileges for role postgres revoke execute on functions from public;
alter default privileges for role postgres in schema public revoke execute on functions from anon, authenticated;
