-- Browser voice demo sessions. Separate from `calls` so demo data never reaches call
-- statistics, the urgent queue or outbreak signals. Only the server writes; owners can
-- read and erase their own rows. No audio is stored.

create table public.web_voice_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  consent_status public.consent_status not null default 'unknown',
  urgent boolean not null default false,
  urgent_reason text check (urgent_reason is null or length(urgent_reason) <= 500),
  symptom_report jsonb check (symptom_report is null or jsonb_typeof(symptom_report) = 'object'),
  end_reason text check (end_reason is null or length(end_reason) <= 100),
  started_at timestamptz not null default now(),
  ended_at timestamptz,
  unique (id, user_id)
);

create table public.web_voice_turns (
  id bigint generated always as identity primary key,
  session_id uuid not null,
  user_id uuid not null,
  role text not null check (role in ('user', 'assistant')),
  content text not null check (length(content) between 1 and 4000),
  created_at timestamptz not null default now(),
  foreign key (session_id, user_id)
    references public.web_voice_sessions(id, user_id) on delete cascade
);

create index web_voice_sessions_recent_idx
  on public.web_voice_sessions(user_id, started_at desc);
create index web_voice_turns_session_idx on public.web_voice_turns(session_id, id);

alter table public.web_voice_sessions enable row level security;
alter table public.web_voice_turns enable row level security;

revoke all on public.web_voice_sessions, public.web_voice_turns from anon, authenticated;
grant select, delete on public.web_voice_sessions to authenticated;
grant select on public.web_voice_turns to authenticated;
grant all on public.web_voice_sessions, public.web_voice_turns to service_role;

create policy web_voice_sessions_owner_read on public.web_voice_sessions
  for select to authenticated using (user_id = (select auth.uid()));
create policy web_voice_sessions_owner_erase on public.web_voice_sessions
  for delete to authenticated using (user_id = (select auth.uid()));
create policy web_voice_turns_owner_read on public.web_voice_turns
  for select to authenticated using (user_id = (select auth.uid()));
