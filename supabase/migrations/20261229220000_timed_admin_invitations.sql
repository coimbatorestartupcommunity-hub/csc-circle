-- An invitation can be prepared now and arrive at a chosen time. The number of the email at Resend is kept, so that the
-- email can be stopped when the invitation is withdrawn before that time.
alter table public.admin_role_invitations
  add column if not exists send_at timestamptz,
  add column if not exists email_id text check (email_id is null or char_length(email_id) between 1 and 100);
