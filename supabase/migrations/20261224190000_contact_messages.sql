-- Messages from the contact form are shown to the administrators, who can mark them as answered.
alter table public.contact_submissions
  add column if not exists handled_at timestamptz,
  add column if not exists handled_by uuid references auth.users (id) on delete set null;

create index if not exists contact_submissions_open_idx on public.contact_submissions (created_at desc) where handled_at is null;
