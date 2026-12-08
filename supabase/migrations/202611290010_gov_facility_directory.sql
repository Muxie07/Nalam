-- Verified directory of government healthcare facilities in and around Greater Chennai.
-- Reference data only: no caller, symptom or call information is ever stored here.
-- Built from official sources by research/chennai-facilities (see data/source_register.csv).
--
-- Distance search: about 200 rows, so the application filters by a latitude/longitude box
-- (indexed) and ranks by great-circle distance in code. PostGIS is not needed at this size and
-- is not enabled; a later move to PostGIS would only replace the box filter.

create table public.facility_categories (
  code text primary key check (code ~ '^[A-Z]$'),
  label_en text not null,
  label_ta text not null,
  is_hospital boolean not null,
  sort_order integer not null
);

create table public.facility_sources (
  id text primary key,
  title text not null,
  publisher text not null,
  url text not null,
  local_file text,
  published text,
  notes text,
  retrieved_at timestamptz
);

create table public.gov_facilities (
  id text primary key,
  official_name text not null,
  common_name text,
  category text not null references public.facility_categories (code),
  ownership text not null check (ownership in ('state_government', 'municipal', 'central_government')),
  department text not null,
  address text,
  locality text,
  zone text,
  division text,
  pincode text check (pincode is null or pincode ~ '^6\d{5}$'),
  lat double precision check (lat is null or lat between -90 and 90),
  lng double precision check (lng is null or lng between -180 and 180),
  coordinate_source text,
  coordinate_accuracy text check (coordinate_accuracy is null or coordinate_accuracy in ('official', 'facility', 'street', 'locality', 'postcode', 'admin')),
  phone text,
  phone_source text,
  verification_status text not null check (verification_status in (
    'verified_official', 'verified_official_multiple', 'ownership_secondary', 'needs_review', 'closed_or_moved')),
  ownership_evidence text not null,
  last_verified date not null,
  emergency_24x7 text not null default 'unknown',
  in_gcc boolean not null default true,
  access text not null default 'public',
  site_id text,
  aliases text[] not null default '{}',
  flags text[] not null default '{}',
  conflicts text[] not null default '{}',
  notes text[] not null default '{}',
  source_flags text[] not null default '{}',
  updated_at timestamptz not null default now(),
  updated_by uuid,
  check ((lat is null) = (lng is null)),
  check ((lat is null) = (coordinate_accuracy is null))
);

-- Box filter for nearest-facility search, and the common dashboard filters.
create index gov_facilities_lat_lng_idx on public.gov_facilities (lat, lng) where lat is not null;
create index gov_facilities_category_idx on public.gov_facilities (category);
create index gov_facilities_locality_idx on public.gov_facilities (lower(locality));

create table public.gov_facility_sources (
  facility_id text not null references public.gov_facilities (id) on delete cascade,
  source_id text not null references public.facility_sources (id),
  primary key (facility_id, source_id)
);

-- Services are stored only when a source supports them.
create table public.gov_facility_services (
  id bigint generated always as identity primary key,
  facility_id text not null references public.gov_facilities (id) on delete cascade,
  service text not null,
  source text not null
);

-- Every administrative change, kept for audit.
create table public.gov_facility_verification_log (
  id bigint generated always as identity primary key,
  facility_id text not null,
  action text not null,
  previous jsonb,
  current jsonb,
  note text,
  actor uuid,
  created_at timestamptz not null default now()
);

-- Possible additions found by external search (e.g. Google Places). Never shown to callers and
-- never labelled government-owned until an administrator approves them into gov_facilities.
create table public.gov_facility_candidates (
  id bigint generated always as identity primary key,
  external_id text not null unique,
  discovered_via text not null,
  name text not null,
  address text,
  lat double precision,
  lng double precision,
  matched_facility_id text references public.gov_facilities (id),
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'duplicate')),
  review_note text,
  reviewed_by uuid,
  reviewed_at timestamptz,
  created_at timestamptz not null default now()
);

-- A facility the voice agent may name: public, verified ownership, and a location.
create view public.gov_facilities_recommendable with (security_invoker = true) as
  select * from public.gov_facilities
  where access = 'public'
    and lat is not null
    and verification_status in ('verified_official', 'verified_official_multiple');

create function public.log_gov_facility_change() returns trigger
  language plpgsql security definer set search_path = public as $$
begin
  new.updated_at := now();
  new.updated_by := auth.uid();
  insert into public.gov_facility_verification_log (facility_id, action, previous, current, actor)
  values (new.id, tg_op, case when tg_op = 'UPDATE' then to_jsonb(old) end, to_jsonb(new), auth.uid());
  return new;
end;
$$;

create trigger gov_facilities_audit before insert or update on public.gov_facilities
  for each row execute function public.log_gov_facility_change();

alter table public.facility_categories enable row level security;
alter table public.facility_sources enable row level security;
alter table public.gov_facilities enable row level security;
alter table public.gov_facility_sources enable row level security;
alter table public.gov_facility_services enable row level security;
alter table public.gov_facility_verification_log enable row level security;
alter table public.gov_facility_candidates enable row level security;

-- Signed-in operators read the directory; only administrators change it.
create policy facility_categories_read on public.facility_categories for select to authenticated using (true);
create policy facility_sources_read on public.facility_sources for select to authenticated using (true);
create policy gov_facilities_read on public.gov_facilities for select to authenticated using (true);
create policy gov_facility_sources_read on public.gov_facility_sources for select to authenticated using (true);
create policy gov_facility_services_read on public.gov_facility_services for select to authenticated using (true);

create policy gov_facilities_admin_write on public.gov_facilities for all to authenticated
  using (coalesce((auth.jwt() -> 'app_metadata' ->> 'role') = 'admin', false))
  with check (coalesce((auth.jwt() -> 'app_metadata' ->> 'role') = 'admin', false));
create policy gov_facility_sources_admin_write on public.gov_facility_sources for all to authenticated
  using (coalesce((auth.jwt() -> 'app_metadata' ->> 'role') = 'admin', false))
  with check (coalesce((auth.jwt() -> 'app_metadata' ->> 'role') = 'admin', false));
create policy gov_facility_services_admin_write on public.gov_facility_services for all to authenticated
  using (coalesce((auth.jwt() -> 'app_metadata' ->> 'role') = 'admin', false))
  with check (coalesce((auth.jwt() -> 'app_metadata' ->> 'role') = 'admin', false));
create policy gov_facility_log_admin_read on public.gov_facility_verification_log for select to authenticated
  using (coalesce((auth.jwt() -> 'app_metadata' ->> 'role') = 'admin', false));
create policy gov_facility_candidates_admin on public.gov_facility_candidates for all to authenticated
  using (coalesce((auth.jwt() -> 'app_metadata' ->> 'role') = 'admin', false))
  with check (coalesce((auth.jwt() -> 'app_metadata' ->> 'role') = 'admin', false));

insert into public.facility_categories (code, label_en, label_ta, is_hospital, sort_order) values
  ('A', 'Major government hospital', 'முக்கிய அரசு மருத்துவமனை', true, 1),
  ('B', 'Government medical college hospital', 'அரசு மருத்துவக் கல்லூரி மருத்துவமனை', true, 2),
  ('C', 'Government peripheral hospital', 'அரசு புறநகர் மருத்துவமனை', true, 3),
  ('D', 'Government maternity hospital', 'அரசு மகப்பேறு மருத்துவமனை', true, 4),
  ('E', 'Government children''s hospital', 'அரசு குழந்தைகள் மருத்துவமனை', true, 5),
  ('F', 'Government specialty hospital', 'அரசு சிறப்பு மருத்துவமனை', true, 6),
  ('G', 'Urban Community Health Centre (UCHC)', 'நகர்ப்புற சமுதாய சுகாதார நிலையம்', false, 7),
  ('H', 'Urban Primary Health Centre (UPHC)', 'நகர்ப்புற ஆரம்ப சுகாதார நிலையம்', false, 8),
  ('I', 'Other government primary healthcare facility', 'பிற அரசு ஆரம்ப சுகாதார மையம்', false, 9),
  ('X', 'Central government hospital (restricted eligibility)', 'மத்திய அரசு மருத்துவமனை (வரம்புக்குட்பட்ட அனுமதி)', true, 10);
