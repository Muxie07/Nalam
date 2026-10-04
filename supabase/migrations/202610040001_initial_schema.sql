create extension if not exists pgcrypto;

create type public.call_status as enum ('active', 'completed', 'failed', 'no_answer');
create type public.call_outcome as enum ('completed', 'declined', 'abusive', 'time_limit', 'urgent_handed_off');
create type public.consent_status as enum ('given', 'declined', 'unknown');
create type public.advisory_scope as enum ('state', 'district', 'ward', 'pincode');
create type public.advisory_severity as enum ('info', 'watch', 'alert');
create type public.facility_type as enum ('PHC', 'CHC', 'GH', 'private');
create type public.cluster_status as enum ('open', 'ack', 'closed');

create table public.contacts (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(name) between 1 and 120),
  phone text not null,
  pincode text,
  ward text,
  district text,
  preferred_language text not null default 'ta' check (preferred_language in ('ta', 'en')),
  consent_to_call boolean not null default false,
  user_id uuid references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  is_sample boolean not null default false,
  unique (user_id, phone)
);

create table public.calls (
  id uuid primary key default gen_random_uuid(),
  call_sid text unique,
  contact_id uuid references public.contacts(id) on delete set null,
  contact_name text,
  from_number text,
  to_number text,
  voice_used text,
  status public.call_status not null default 'active',
  outcome public.call_outcome,
  consent_status public.consent_status not null default 'unknown',
  urgent boolean not null default false,
  recording_sid text,
  recording_url text,
  recording_duration integer check (recording_duration is null or recording_duration >= 0),
  started_at timestamptz not null default now(),
  ended_at timestamptz,
  user_id uuid not null references auth.users(id) on delete cascade
);

create table public.symptom_reports (
  id uuid primary key default gen_random_uuid(),
  call_id uuid not null references public.calls(id) on delete cascade,
  household_size integer check (household_size is null or household_size >= 1),
  anyone_with_fever boolean not null,
  affected_people jsonb not null default '[]'::jsonb,
  travel_history text,
  stagnant_water_nearby boolean,
  water_supply_concern boolean,
  red_flag boolean not null default false,
  captured_at timestamptz not null default now(),
  user_id uuid not null references auth.users(id) on delete cascade,
  check (jsonb_typeof(affected_people) = 'array')
);

create table public.call_reports (
  id uuid primary key default gen_random_uuid(),
  call_id uuid not null unique references public.calls(id) on delete cascade,
  transcript text,
  summary text not null,
  sentiment text,
  health_concerns jsonb not null default '[]'::jsonb,
  grievances jsonb not null default '[]'::jsonb,
  raw_analysis jsonb not null default '{"confidence_score":0,"data_source":"none","status":"recording_unavailable"}'::jsonb,
  processed_at timestamptz not null default now(),
  user_id uuid not null references auth.users(id) on delete cascade,
  check (jsonb_typeof(health_concerns) = 'array'),
  check (jsonb_typeof(grievances) = 'array')
);

create table public.advisories (
  id uuid primary key default gen_random_uuid(),
  scope public.advisory_scope not null,
  scope_value text not null,
  disease_name_en text not null,
  disease_name_ta text not null,
  severity public.advisory_severity not null,
  key_symptoms_ta text not null,
  prevention_ta jsonb not null default '[]'::jsonb,
  issued_on date not null,
  valid_until date not null,
  source_url text not null,
  is_sample boolean not null default false,
  created_by uuid references auth.users(id) on delete set null,
  user_id uuid references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  check (valid_until >= issued_on),
  check (jsonb_typeof(prevention_ta) = 'array')
);

create table public.facilities (
  id uuid primary key default gen_random_uuid(),
  name_en text not null,
  name_ta text not null,
  type public.facility_type not null,
  address_ta text not null,
  district text not null,
  ward text,
  pincode text,
  phone text,
  open_hours text,
  is_24x7 boolean not null default false,
  lat double precision check (lat is null or lat between -90 and 90),
  lng double precision check (lng is null or lng between -180 and 180),
  is_sample boolean not null default false,
  created_by uuid references auth.users(id) on delete set null,
  user_id uuid references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);

create table public.urgent_flags (
  id uuid primary key default gen_random_uuid(),
  call_id uuid not null references public.calls(id) on delete cascade,
  reason text not null check (length(reason) between 1 and 500),
  created_at timestamptz not null default now(),
  acknowledged_by uuid references auth.users(id) on delete set null,
  acknowledged_at timestamptz,
  user_id uuid not null references auth.users(id) on delete cascade
);

create table public.outbreak_clusters (
  id uuid primary key default gen_random_uuid(),
  district text not null,
  ward text,
  window_start timestamptz not null,
  window_end timestamptz not null,
  fever_reports integer not null check (fever_reports >= 0),
  total_reached integer not null check (total_reached >= 0),
  rate numeric(8, 5) not null check (rate between 0 and 1),
  status public.cluster_status not null default 'open',
  created_at timestamptz not null default now(),
  user_id uuid not null references auth.users(id) on delete cascade,
  check (window_end > window_start),
  check (fever_reports <= total_reached)
);

create table public.settings (
  user_id uuid primary key references auth.users(id) on delete cascade,
  cluster_rate_threshold numeric(5, 4) not null default 0.10 check (cluster_rate_threshold between 0 and 1),
  cluster_min_reports integer not null default 5 check (cluster_min_reports >= 1),
  recording_retention_days integer not null default 30 check (recording_retention_days between 1 and 3650),
  call_time_limit_seconds integer not null default 240 check (call_time_limit_seconds between 30 and 3600),
  voice text not null default 'Aoede',
  updated_at timestamptz not null default now()
);

create index contacts_area_idx on public.contacts(user_id, district, ward, pincode);
create index calls_recent_idx on public.calls(user_id, started_at desc);
create index calls_contact_idx on public.calls(user_id, contact_id, started_at desc);
create index symptom_reports_recent_idx on public.symptom_reports(user_id, captured_at desc);
create index advisories_resolution_idx on public.advisories(scope, scope_value, valid_until desc) where is_sample = false;
create index facilities_resolution_idx on public.facilities(district, ward, pincode) where is_sample = false;
create index urgent_flags_queue_idx on public.urgent_flags(user_id, acknowledged_at, created_at desc);
create index clusters_area_idx on public.outbreak_clusters(user_id, district, ward, status);

alter table public.contacts enable row level security;
alter table public.calls enable row level security;
alter table public.symptom_reports enable row level security;
alter table public.call_reports enable row level security;
alter table public.advisories enable row level security;
alter table public.facilities enable row level security;
alter table public.urgent_flags enable row level security;
alter table public.outbreak_clusters enable row level security;
alter table public.settings enable row level security;

create policy contacts_owner on public.contacts for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy contacts_sample_read on public.contacts for select to authenticated
  using (is_sample = true and user_id is null);
create policy calls_owner on public.calls for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy symptom_reports_owner on public.symptom_reports for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy call_reports_owner on public.call_reports for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy advisories_read on public.advisories for select to authenticated
  using (user_id is null or user_id = (select auth.uid()));
create policy advisories_manage on public.advisories for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy facilities_read on public.facilities for select to authenticated
  using (user_id is null or user_id = (select auth.uid()));
create policy facilities_manage on public.facilities for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy urgent_flags_owner on public.urgent_flags for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy clusters_owner on public.outbreak_clusters for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy settings_owner on public.settings for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

comment on table public.outbreak_clusters is 'Signals for human review only; not confirmed outbreaks.';
