-- Household details for the monitoring sheet: where the household is and who lives there.
-- Collected only after the caller agrees to the note question; names and ages are personal data
-- under the DPDP Act 2023 and fall under the same owner-only row-level security as the rest of
-- symptom_reports (policy symptom_reports_owner).
alter table public.symptom_reports
  add column area text check (area is null or length(area) <= 80),
  add column pincode text check (pincode is null or pincode ~ '^[1-9][0-9]{5}$'),
  add column members jsonb not null default '[]'::jsonb
    check (jsonb_typeof(members) = 'array' and jsonb_array_length(members) <= 20);

comment on column public.symptom_reports.area is 'Area the caller named, as said.';
comment on column public.symptom_reports.pincode is 'Six-digit Indian pincode the caller gave.';
comment on column public.symptom_reports.members is 'Household members as [{name, age}], as told by the caller.';
