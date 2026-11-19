-- Local database contract tests for 202611100007_trial_gather_idempotency.sql.
-- `npx supabase test db` runs these 29 SQL assertions with a deterministic
-- single-claim fallback fixture. `npm run test:trial-db` is authoritative for
-- concurrency: it first verifies two simultaneous PostgREST claims, then runs
-- this same SQL suite against that persisted result.

create extension if not exists pgtap with schema extensions;

-- The trial turn table has a real FK to calls.call_sid, which in turn needs an
-- auth.users owner. The fixed IDs are test-only; the pgTAP transaction rolls
-- these fixtures back, and explicit cleanup below also handles normal runs.
insert into auth.users (
  id, aud, role, email, encrypted_password, raw_app_meta_data, raw_user_meta_data
) values (
  '99999999-9999-4999-8999-999999999999',
  'authenticated',
  'authenticated',
  'trial-gather-sql-fixture@example.invalid',
  '',
  '{}'::jsonb,
  '{}'::jsonb
) on conflict (id) do nothing;

insert into public.calls (id, call_sid, status, user_id)
values (
  '88888888-8888-4888-8888-888888888888',
  'CAaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
  'active',
  '99999999-9999-4999-8999-999999999999'
) on conflict (call_sid) do nothing;

select extensions.plan(29);

select extensions.ok(
  (select relrowsecurity from pg_class where oid = 'public.trial_gather_turns'::regclass),
  'trial turn table has RLS enabled'
);
select extensions.ok(
  not has_table_privilege('anon', 'public.trial_gather_turns', 'select')
  and not has_table_privilege('anon', 'public.trial_gather_turns', 'insert')
  and not has_table_privilege('anon', 'public.trial_gather_turns', 'update')
  and not has_table_privilege('anon', 'public.trial_gather_turns', 'delete'),
  'anon has no direct access to trial turn metadata'
);
select extensions.ok(
  not has_table_privilege('authenticated', 'public.trial_gather_turns', 'select')
  and not has_table_privilege('authenticated', 'public.trial_gather_turns', 'insert')
  and not has_table_privilege('authenticated', 'public.trial_gather_turns', 'update')
  and not has_table_privilege('authenticated', 'public.trial_gather_turns', 'delete'),
  'authenticated has no direct access to trial turn metadata'
);
select extensions.ok(
  has_table_privilege('service_role', 'public.trial_gather_turns', 'select')
  and has_table_privilege('service_role', 'public.trial_gather_turns', 'insert')
  and has_table_privilege('service_role', 'public.trial_gather_turns', 'update')
  and has_table_privilege('service_role', 'public.trial_gather_turns', 'delete'),
  'service_role has the table privileges needed by the Edge Function'
);
select extensions.ok(
  not has_function_privilege('anon', 'public.claim_trial_gather_turn(text,uuid,timestamp with time zone,uuid)', 'execute'),
  'anon cannot execute the claim RPC'
);
select extensions.ok(
  not has_function_privilege('anon', 'public.start_trial_gather_turn(text,uuid,uuid)', 'execute'),
  'anon cannot execute the start RPC'
);
select extensions.ok(
  not has_function_privilege('anon', 'public.complete_trial_gather_turn(text,uuid,uuid,text)', 'execute'),
  'anon cannot execute the completion RPC'
);
select extensions.ok(
  not has_function_privilege('anon', 'public.fail_trial_gather_turn(text,uuid,uuid)', 'execute'),
  'anon cannot execute the failure RPC'
);
select extensions.ok(
  not has_function_privilege('authenticated', 'public.claim_trial_gather_turn(text,uuid,timestamp with time zone,uuid)', 'execute'),
  'authenticated cannot execute the claim RPC'
);
select extensions.ok(
  not has_function_privilege('authenticated', 'public.start_trial_gather_turn(text,uuid,uuid)', 'execute'),
  'authenticated cannot execute the start RPC'
);
select extensions.ok(
  not has_function_privilege('authenticated', 'public.complete_trial_gather_turn(text,uuid,uuid,text)', 'execute'),
  'authenticated cannot execute the completion RPC'
);
select extensions.ok(
  not has_function_privilege('authenticated', 'public.fail_trial_gather_turn(text,uuid,uuid)', 'execute'),
  'authenticated cannot execute the failure RPC'
);
select extensions.ok(
  has_function_privilege('service_role', 'public.claim_trial_gather_turn(text,uuid,timestamp with time zone,uuid)', 'execute'),
  'service_role can execute the claim RPC'
);
select extensions.ok(
  has_function_privilege('service_role', 'public.start_trial_gather_turn(text,uuid,uuid)', 'execute'),
  'service_role can execute the start RPC'
);
select extensions.ok(
  has_function_privilege('service_role', 'public.complete_trial_gather_turn(text,uuid,uuid,text)', 'execute'),
  'service_role can execute the completion RPC'
);
select extensions.ok(
  has_function_privilege('service_role', 'public.fail_trial_gather_turn(text,uuid,uuid)', 'execute'),
  'service_role can execute the failure RPC'
);

-- Reuse the concurrent result from the wrapper when present. For direct
-- `supabase test db` runs, build a clean deterministic processing fixture so
-- the SQL state-transition assertions are independently repeatable. This
-- fallback validates RPC state, while only the wrapper is a concurrency test.
do $$
declare
  initial_result text;
begin
  if not exists (
    select 1 from public.trial_gather_turns
    where call_sid = 'CAaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'
      and turn_id = '11111111-1111-4111-8111-111111111111'
      and status = 'processing'
      and claim_token in (
        'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid,
        'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'::uuid
      )
  ) then
    delete from public.trial_gather_turns
    where call_sid = 'CAaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'
      and turn_id = '11111111-1111-4111-8111-111111111111';
    select result into initial_result
    from public.claim_trial_gather_turn(
      'CAaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
      '11111111-1111-4111-8111-111111111111',
      now() + interval '10 minutes',
      'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
    );
    if initial_result <> 'claimed' then
      raise exception 'could_not_prepare_trial_gather_state_fixture';
    end if;
  end if;
end;
$$;

create temporary table trial_claim_results (
  worker text,
  result text,
  active_claim uuid,
  encrypted_result text
);
insert into trial_claim_results
select 'race', status, claim_token, encrypted_result
from public.trial_gather_turns
where call_sid = 'CAaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'
  and turn_id = '11111111-1111-4111-8111-111111111111';
select extensions.ok(
  (select result = 'processing' and active_claim in (
      'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid,
      'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'::uuid
    ) from trial_claim_results where worker = 'race'),
  'one processing claim is persisted (concurrency is verified by the wrapper)'
);
select extensions.ok(
  (select lease_until > now() from public.trial_gather_turns
   where call_sid = 'CAaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'
     and turn_id = '11111111-1111-4111-8111-111111111111'),
  'processing claim holds an unexpired lease'
);
select extensions.ok(
  (select encrypted_result is null from public.trial_gather_turns
   where call_sid = 'CAaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'
     and turn_id = '11111111-1111-4111-8111-111111111111'),
  'processing claim has no cached result'
);
select extensions.ok(
  (select count(*) = 1 from public.trial_gather_turns
   where call_sid = 'CAaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'
     and turn_id = '11111111-1111-4111-8111-111111111111'),
  'claim key has only one row'
);

-- Expire A's lease and prove only the new fencing token can make progress.
update public.trial_gather_turns set lease_until = now() - interval '1 second'
where call_sid = 'CAaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'
  and turn_id = '11111111-1111-4111-8111-111111111111';
insert into trial_claim_results
select 'reclaimed', result, active_claim, encrypted_result
from public.claim_trial_gather_turn(
  'CAaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
  '11111111-1111-4111-8111-111111111111',
  now() + interval '10 minutes',
  'cccccccc-cccc-4ccc-8ccc-cccccccccccc'
);
select extensions.ok(
  (select result = 'claimed' and active_claim = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc'::uuid
   from trial_claim_results where worker = 'reclaimed'),
  'an expired processing lease is reclaimed with a new claim token'
);
select extensions.ok(
  not public.start_trial_gather_turn(
    'CAaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
    '11111111-1111-4111-8111-111111111111',
    (select active_claim from trial_claim_results where worker = 'race')
  ),
  'stale worker cannot transition the reclaimed turn'
);
select extensions.ok(
  not public.complete_trial_gather_turn(
    'CAaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
    '11111111-1111-4111-8111-111111111111',
    (select active_claim from trial_claim_results where worker = 'race'),
    'AA.AA'
  ),
  'stale worker cannot complete the reclaimed turn'
);
select extensions.ok(
  not public.fail_trial_gather_turn(
    'CAaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
    '11111111-1111-4111-8111-111111111111',
    (select active_claim from trial_claim_results where worker = 'race')
  ),
  'stale worker cannot fail the reclaimed turn'
);

select extensions.ok(
  public.start_trial_gather_turn(
    'CAaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
    '11111111-1111-4111-8111-111111111111',
    'cccccccc-cccc-4ccc-8ccc-cccccccccccc'
  ),
  'current worker records outcome_unknown before external processing'
);
insert into trial_claim_results
select 'unknown', result, active_claim, encrypted_result
from public.claim_trial_gather_turn(
  'CAaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
  '11111111-1111-4111-8111-111111111111',
  now() + interval '10 minutes',
  'dddddddd-dddd-4ddd-8ddd-dddddddddddd'
);
select extensions.ok(
  (select result = 'outcome_unknown' from trial_claim_results where worker = 'unknown'),
  'outcome_unknown is never automatically reclaimed'
);
select extensions.ok(
  public.complete_trial_gather_turn(
    'CAaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
    '11111111-1111-4111-8111-111111111111',
    'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
    'AA.AA'
  ),
  'current worker can complete outcome_unknown with opaque ciphertext'
);
insert into trial_claim_results
select 'completed', result, active_claim, encrypted_result
from public.claim_trial_gather_turn(
  'CAaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
  '11111111-1111-4111-8111-111111111111',
  now() + interval '10 minutes',
  'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee'
);
select extensions.ok(
  (select result = 'completed' and encrypted_result = 'AA.AA'
   from trial_claim_results where worker = 'completed'),
  'completed turns return cached ciphertext and cannot be reopened'
);

-- Expiration is checked even when a caller supplies a future proposed expiry.
update public.trial_gather_turns
set created_at = now() - interval '20 minutes', expires_at = now() - interval '10 minutes'
where call_sid = 'CAaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'
  and turn_id = '11111111-1111-4111-8111-111111111111';
insert into trial_claim_results
select 'expired', result, active_claim, encrypted_result
from public.claim_trial_gather_turn(
  'CAaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
  '11111111-1111-4111-8111-111111111111',
  now() + interval '10 minutes',
  'ffffffff-ffff-4fff-8fff-ffffffffffff'
);
select extensions.ok(
  (select result = 'expired' from trial_claim_results where worker = 'expired'),
  'expired turn cannot be claimed even with a new proposed expiry'
);

-- Remove only the fixtures created above. If the wrapper supplied the same
-- Call SID, its different call ID is left for the wrapper's own cleanup.
delete from public.trial_gather_turns
where call_sid = 'CAaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
delete from public.calls
where id = '88888888-8888-4888-8888-888888888888';
delete from auth.users
where id = '99999999-9999-4999-8999-999999999999';

select * from extensions.finish();
