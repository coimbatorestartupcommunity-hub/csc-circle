-- A team meeting can carry a PDF, can tell everybody about their own access to the admin dashboard, and keeps its notes:
-- what was decided, and who does what until when.
alter table public.team_meetings
  add column if not exists access_note boolean not null default false,
  add column if not exists attachment_path text check (attachment_path is null or attachment_path ~ '^team-documents/[0-9a-f-]{36}\.pdf$'),
  add column if not exists attachment_name text check (attachment_name is null or char_length(attachment_name) between 1 and 120),
  add column if not exists decisions text not null default '' check (char_length(decisions) <= 4000),
  add column if not exists tasks jsonb not null default '[]'::jsonb check (jsonb_typeof(tasks) = 'array'),
  add column if not exists notes_sent_at timestamptz;
