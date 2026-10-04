alter table public.calls
  add column if not exists recording_started_at timestamptz,
  add column if not exists recording_start_token uuid;

comment on column public.calls.recording_start_token is
  'One-time lease token preventing a retried consent tool call from starting duplicate recordings.';
