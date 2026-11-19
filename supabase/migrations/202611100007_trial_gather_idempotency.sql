create table public.trial_gather_turns (
  call_sid text not null references public.calls(call_sid) on delete cascade,
  turn_id uuid not null,
  status text not null check (status in ('processing', 'outcome_unknown', 'completed', 'failed')),
  claim_token uuid not null,
  lease_until timestamptz,
  encrypted_result text,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  primary key (call_sid, turn_id),
  check (expires_at > created_at and expires_at <= created_at + interval '15 minutes'),
  check ((status = 'processing' and lease_until is not null and encrypted_result is null)
      or (status = 'completed' and lease_until is null and encrypted_result is not null)
      or (status = 'outcome_unknown' and lease_until is null and encrypted_result is null)
      or (status = 'failed' and lease_until is null))
);

alter table public.trial_gather_turns enable row level security;
revoke all on public.trial_gather_turns from anon, authenticated;
grant select, insert, update, delete on public.trial_gather_turns to service_role;

create or replace function public.claim_trial_gather_turn(
  p_call_sid text, p_turn_id uuid, p_expires_at timestamptz, p_claim_token uuid
) returns table(result text, active_claim uuid, encrypted_result text)
language plpgsql security definer set search_path = public, pg_temp as $$
declare r public.trial_gather_turns%rowtype;
begin
  if p_call_sid !~ '^CA[0-9a-fA-F]{32}$' or p_turn_id is null or p_claim_token is null
     or p_expires_at <= now() or p_expires_at > now() + interval '15 minutes' then
    raise exception 'invalid_trial_turn_claim' using errcode = '22023';
  end if;
  insert into public.trial_gather_turns(call_sid, turn_id, status, claim_token, lease_until, expires_at)
  values (p_call_sid, p_turn_id, 'processing', p_claim_token, now() + interval '60 seconds', p_expires_at)
  on conflict do nothing;
  if found then return query select 'claimed', p_claim_token, null::text; return; end if;
  select * into r from public.trial_gather_turns t
    where t.call_sid = p_call_sid and t.turn_id = p_turn_id for update;
  if not found then return query select 'missing', null::uuid, null::text; return; end if;
  if r.expires_at <= now() then return query select 'expired', null::uuid, null::text; return; end if;
  if r.status = 'completed' then return query select 'completed', null::uuid, r.encrypted_result; return; end if;
  if r.status = 'outcome_unknown' then return query select 'outcome_unknown', null::uuid, null::text; return; end if;
  if r.status = 'failed' then return query select 'failed', null::uuid, null::text; return; end if;
  if r.lease_until > now() then return query select 'processing', null::uuid, null::text; return; end if;
  update public.trial_gather_turns t set claim_token = p_claim_token, lease_until = now() + interval '60 seconds'
    where t.call_sid = p_call_sid and t.turn_id = p_turn_id;
  return query select 'claimed', p_claim_token, null::text;
end; $$;

create or replace function public.start_trial_gather_turn(
  p_call_sid text, p_turn_id uuid, p_claim_token uuid
) returns boolean language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if p_call_sid !~ '^CA[0-9a-fA-F]{32}$' or p_turn_id is null or p_claim_token is null then
    raise exception 'invalid_trial_turn_start' using errcode = '22023';
  end if;
  update public.trial_gather_turns set status = 'outcome_unknown', lease_until = null
    where call_sid = p_call_sid and turn_id = p_turn_id and claim_token = p_claim_token
      and status = 'processing' and lease_until > now() and expires_at > now();
  return found;
end; $$;

create or replace function public.complete_trial_gather_turn(
  p_call_sid text, p_turn_id uuid, p_claim_token uuid, p_encrypted_result text
) returns boolean language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if p_call_sid !~ '^CA[0-9a-fA-F]{32}$' or p_turn_id is null or p_claim_token is null
     or p_encrypted_result is null or length(p_encrypted_result) > 65536 then
    raise exception 'invalid_trial_turn_completion' using errcode = '22023';
  end if;
  update public.trial_gather_turns set status = 'completed', lease_until = null, encrypted_result = p_encrypted_result
    where call_sid = p_call_sid and turn_id = p_turn_id and claim_token = p_claim_token
      and status = 'outcome_unknown' and expires_at > now();
  return found;
end; $$;

create or replace function public.fail_trial_gather_turn(
  p_call_sid text, p_turn_id uuid, p_claim_token uuid
) returns boolean language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if p_call_sid !~ '^CA[0-9a-fA-F]{32}$' or p_turn_id is null or p_claim_token is null then
    raise exception 'invalid_trial_turn_failure' using errcode = '22023';
  end if;
  update public.trial_gather_turns set status = 'failed', lease_until = null
    where call_sid = p_call_sid and turn_id = p_turn_id and claim_token = p_claim_token
      and status = 'processing' and expires_at > now();
  return found;
end; $$;

revoke all on function public.claim_trial_gather_turn(text, uuid, timestamptz, uuid) from public, anon, authenticated;
revoke all on function public.complete_trial_gather_turn(text, uuid, uuid, text) from public, anon, authenticated;
revoke all on function public.start_trial_gather_turn(text, uuid, uuid) from public, anon, authenticated;
revoke all on function public.fail_trial_gather_turn(text, uuid, uuid) from public, anon, authenticated;
grant execute on function public.claim_trial_gather_turn(text, uuid, timestamptz, uuid) to service_role;
grant execute on function public.complete_trial_gather_turn(text, uuid, uuid, text) to service_role;
grant execute on function public.start_trial_gather_turn(text, uuid, uuid) to service_role;
grant execute on function public.fail_trial_gather_turn(text, uuid, uuid) to service_role;
