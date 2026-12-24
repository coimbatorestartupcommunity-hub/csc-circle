-- Left over from the first WhatsApp agent, which ran outside this website. Nothing reads these tables any more, and
-- the triggers copied every change of events, startups, reviews and memberships into a table that nobody emptied.
drop trigger if exists trg_capture_events_change on public.events;
drop trigger if exists trg_capture_startups_change on public.directory_startups;
drop trigger if exists trg_capture_reviews_change on public.reviews;
drop trigger if exists trg_capture_claims_change on public.membership_claims;
drop trigger if exists trg_capture_memberships_change on public.memberships;
drop function if exists public.csc_fn_capture_agent_change();
drop table if exists public.csc_agent_change_outbox;
drop table if exists public.csc_agent_verified_sessions;
drop table if exists public.csc_agent_deployment_history;

-- The contact page saves messages directly since 20261224190000_contact_messages.
drop function if exists public.submit_contact_inquiry(text, text, text, text, boolean, text, text, text, text, jsonb);
