-- Durable outbound call queue, a per-tenant concurrency cap that is a setting, and a slot
-- heartbeat so a dead relay frees its slot within minutes instead of hours.
--
-- Flow: outbound-call stores every eligible contact as a `call_jobs` row (queued). The dispatcher
-- (outbound-call for the first few, then the call-dispatcher function on a schedule and after
-- each call ends) claims ready jobs with claim_call_jobs(), which, under the same per-tenant
-- advisory lock as reserve_outbound_call_slot, inserts the `calls` row and the slot in one step.
-- When the call leaves `active`, a trigger settles the job: done, or queued again with backoff
-- for no-answer/busy/failed, until max_attempts. Nothing here dials; only the edge function does.

-- 1. The cap per tenant becomes a setting. Default stays 3; 100 is the hard ceiling until a
--    load test and provider quotas justify more (docs/SCALING.md).
alter table public.settings
  add column if not exists max_concurrent_calls integer not null default 3
    check (max_concurrent_calls between 1 and 100);

create or replace function public.outbound_call_cap(p_user_id uuid)
returns integer
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select coalesce(
    (select s.max_concurrent_calls from public.settings s where s.user_id = p_user_id),
    3
  );
$$;

-- Expired slots: the call is marked failed (the slot trigger and the job trigger follow).
-- Callers must hold the tenant's advisory lock.
create or replace function public.expire_outbound_call_slots(p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  update public.calls
    set status = 'failed', ended_at = now()
    where id in (
      select s.call_id from public.outbound_call_slots s
      where s.user_id = p_user_id and s.expires_at <= now()
    ) and status = 'active';
  delete from public.outbound_call_slots
    where user_id = p_user_id and expires_at <= now();
end;
$$;

-- Same signature and lock as before; the cap now comes from settings.
create or replace function public.reserve_outbound_call_slot(
  p_user_id uuid, p_call_id uuid, p_ttl_seconds integer default 7200
)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if p_ttl_seconds is null or p_ttl_seconds < 60 or p_ttl_seconds > 7200 then
    raise exception 'invalid_slot_ttl' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtext(p_user_id::text)::bigint);
  perform public.expire_outbound_call_slots(p_user_id);
  if (select count(*) from public.outbound_call_slots where user_id = p_user_id)
      >= public.outbound_call_cap(p_user_id) then
    return false;
  end if;
  insert into public.outbound_call_slots(user_id, call_id, expires_at)
    values (p_user_id, p_call_id, now() + make_interval(secs => p_ttl_seconds));
  return true;
end;
$$;

-- 2. Heartbeat: the relay calls this every ~45 s while the call is live. It never revives an
--    expired slot and never extends a call that is no longer active.
create or replace function public.heartbeat_outbound_call_slot(
  p_call_id uuid, p_ttl_seconds integer default 150
)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  touched integer;
begin
  if p_ttl_seconds is null or p_ttl_seconds < 30 or p_ttl_seconds > 7200 then
    raise exception 'invalid_slot_ttl' using errcode = '22023';
  end if;
  update public.outbound_call_slots s
    set expires_at = now() + make_interval(secs => p_ttl_seconds)
    where s.call_id = p_call_id
      and s.expires_at > now()
      and exists (select 1 from public.calls c where c.id = p_call_id and c.status = 'active');
  get diagnostics touched = row_count;
  return touched > 0;
end;
$$;

-- 3. The queue.
create table public.call_jobs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  contact_id uuid not null references public.contacts(id) on delete cascade,
  status text not null default 'queued'
    check (status in ('queued', 'dialing', 'in_call', 'done', 'failed', 'cancelled')),
  attempts integer not null default 0 check (attempts >= 0),
  max_attempts integer not null default 3 check (max_attempts between 1 and 5),
  next_attempt_at timestamptz not null default now(),
  call_id uuid references public.calls(id) on delete set null,
  last_error text check (last_error is null or length(last_error) <= 240),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (attempts <= max_attempts)
);

-- One open job per contact: a contact can never be queued or dialled twice at once.
create unique index call_jobs_one_open_per_contact
  on public.call_jobs(user_id, contact_id)
  where status in ('queued', 'dialing', 'in_call');
create index call_jobs_ready_idx
  on public.call_jobs(user_id, next_attempt_at)
  where status = 'queued';
create index call_jobs_call_idx on public.call_jobs(call_id) where call_id is not null;

alter table public.call_jobs enable row level security;
-- Operators see their own queue and may remove jobs that are not on the line; every other
-- change goes through the service-role functions below.
create policy call_jobs_owner_read on public.call_jobs for select to authenticated
  using (user_id = (select auth.uid()));
create policy call_jobs_owner_remove on public.call_jobs for delete to authenticated
  using (user_id = (select auth.uid()) and status not in ('dialing', 'in_call'));
revoke all on public.call_jobs from anon, authenticated;
grant select, delete on public.call_jobs to authenticated;
grant all on public.call_jobs to service_role;

/** Minutes to wait before attempt n+1 after n failed attempts: 5, 10, 20, ... capped at 60. */
create or replace function public.call_job_backoff(p_attempts integer)
returns interval
language sql
immutable
as $$
  select make_interval(mins => least(60, 5 * power(2, greatest(p_attempts, 1) - 1)::integer));
$$;

-- Adds consented, real contacts of this tenant to the queue. Contacts that already have an
-- open job are reported, not queued twice.
create or replace function public.enqueue_call_jobs(
  p_user_id uuid, p_contact_ids uuid[], p_max_attempts integer default 3
)
returns table (contact_id uuid, job_id uuid, job_status text, created boolean)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
#variable_conflict use_column
begin
  if coalesce(array_length(p_contact_ids, 1), 0) > 500 then
    raise exception 'too_many_contacts' using errcode = '22023';
  end if;
  return query
  with fresh as (
    insert into public.call_jobs(user_id, contact_id, max_attempts)
    select p_user_id, c.id, p_max_attempts
      from public.contacts c
      where c.id = any(p_contact_ids)
        and c.user_id = p_user_id
        and c.consent_to_call
        and not c.is_sample
    on conflict (user_id, contact_id) where status in ('queued', 'dialing', 'in_call')
      do nothing
    returning id, contact_id, status
  )
  select f.contact_id, f.id, f.status, true from fresh f
  union all
  select j.contact_id, j.id, j.status, false
    from public.call_jobs j
    where j.user_id = p_user_id
      and j.contact_id = any(p_contact_ids)
      and j.status in ('queued', 'dialing', 'in_call')
      and not exists (select 1 from fresh f where f.contact_id = j.contact_id);
end;
$$;

-- Ready jobs become calls. Per tenant: take the tenant lock (the same one
-- reserve_outbound_call_slot takes), expire dead slots, drop jobs whose contact no longer
-- consents, then claim up to the free slots with FOR UPDATE SKIP LOCKED. Each claimed job gets
-- its `calls` row (status active) and its slot in the same transaction, so the cap, the
-- one-active-call-per-contact index and the queue can never disagree.
-- Calling hours are checked by the caller before it claims (they are deployment settings).
create or replace function public.claim_call_jobs(
  p_limit integer,
  p_from_number text,
  p_default_voice text default 'Charon',
  p_user_id uuid default null
)
returns table (
  job_id uuid, call_id uuid, user_id uuid, contact_id uuid,
  contact_name text, to_number text, voice text, attempt integer
)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
#variable_conflict use_column
declare
  tenant uuid;
  free_slots integer;
  taken integer := 0;
  ttl integer;
  tenant_voice text;
  job record;
  new_call uuid;
begin
  if p_limit is null or p_limit < 1 or p_limit > 200 then
    raise exception 'invalid_claim_limit' using errcode = '22023';
  end if;
  for tenant in
    select distinct j.user_id from public.call_jobs j
      where j.status in ('queued', 'dialing', 'in_call')
        and (p_user_id is null or j.user_id = p_user_id)
      order by 1
  loop
    exit when taken >= p_limit;
    perform pg_advisory_xact_lock(hashtext(tenant::text)::bigint);
    perform public.expire_outbound_call_slots(tenant);
    perform public.recover_orphaned_call_jobs(tenant);
    update public.call_jobs j
      set status = 'cancelled', last_error = 'consent_withdrawn', updated_at = now()
      from public.contacts c
      where j.user_id = tenant and j.status = 'queued' and c.id = j.contact_id
        and (not c.consent_to_call or c.is_sample or c.user_id is distinct from tenant);
    free_slots := public.outbound_call_cap(tenant)
      - (select count(*) from public.outbound_call_slots s where s.user_id = tenant);
    continue when free_slots <= 0;
    select least(7200, coalesce(s.call_time_limit_seconds, 240) + 180), s.voice
      into ttl, tenant_voice
      from public.settings s where s.user_id = tenant;
    ttl := coalesce(ttl, 420);
    for job in
      select j.id, j.contact_id, j.attempts, c.name, c.phone
        from public.call_jobs j
        join public.contacts c on c.id = j.contact_id
        where j.user_id = tenant
          and j.status = 'queued'
          and j.next_attempt_at <= now()
          and not exists (
            select 1 from public.calls a
            where a.user_id = tenant and a.contact_id = j.contact_id and a.status = 'active'
          )
        order by j.next_attempt_at, j.created_at, j.id
        limit least(free_slots, p_limit - taken)
        for update of j skip locked
    loop
      new_call := gen_random_uuid();
      begin
        insert into public.calls(
          id, contact_id, contact_name, from_number, to_number, voice_used,
          status, consent_status, user_id
        ) values (
          new_call, job.contact_id, job.name, p_from_number, job.phone,
          coalesce(tenant_voice, p_default_voice), 'active', 'unknown', tenant
        );
      exception when unique_violation then
        -- Another path started a call to this contact: leave the job for a later round.
        continue;
      end;
      insert into public.outbound_call_slots(user_id, call_id, expires_at)
        values (tenant, new_call, now() + make_interval(secs => ttl));
      update public.call_jobs
        set status = 'dialing', attempts = attempts + 1, call_id = new_call,
            last_error = null, updated_at = now()
        where id = job.id;
      job_id := job.id;
      call_id := new_call;
      user_id := tenant;
      contact_id := job.contact_id;
      contact_name := job.name;
      to_number := job.phone;
      voice := coalesce(tenant_voice, p_default_voice);
      attempt := job.attempts + 1;
      taken := taken + 1;
      return next;
    end loop;
  end loop;
end;
$$;

-- Decides what happens to a job after its call ended with this status.
create or replace function public.settle_call_job(
  p_job_id uuid, p_call_status text, p_urgent boolean, p_consent text, p_outcome text
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  update public.call_jobs j
    set status = case
          -- A conversation happened (completed, an outcome, or a consent answer either way),
          -- or a danger sign was raised: never call again automatically.
          when p_call_status = 'completed' or p_urgent
               or coalesce(p_consent, 'unknown') <> 'unknown'
               or p_outcome is not null then 'done'
          when j.attempts >= j.max_attempts then 'failed'
          else 'queued'
        end,
        next_attempt_at = case
          when p_call_status in ('no_answer', 'failed') and j.attempts < j.max_attempts
               and not p_urgent and coalesce(p_consent, 'unknown') = 'unknown'
               and p_outcome is null
            then now() + public.call_job_backoff(j.attempts)
          else j.next_attempt_at
        end,
        last_error = coalesce(j.last_error,
          case when p_call_status in ('no_answer', 'failed') then p_call_status end),
        updated_at = now()
    where j.id = p_job_id and j.status in ('dialing', 'in_call');
end;
$$;

-- Jobs whose call row disappeared or ended without the trigger seeing it.
create or replace function public.recover_orphaned_call_jobs(p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  job record;
begin
  for job in
    select j.id, c.status::text as call_status, c.urgent, c.consent_status::text as consent,
           c.outcome::text as outcome
      from public.call_jobs j
      left join public.calls c on c.id = j.call_id
      where j.user_id = p_user_id and j.status in ('dialing', 'in_call')
        and (c.id is null or c.status <> 'active')
      for update of j skip locked
  loop
    perform public.settle_call_job(
      job.id, coalesce(job.call_status, 'failed'), coalesce(job.urgent, false),
      job.consent, job.outcome
    );
  end loop;
end;
$$;

create or replace function public.settle_call_job_after_call_end()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  job_id uuid;
begin
  if old.status = 'active' and new.status <> 'active' then
    for job_id in
      select j.id from public.call_jobs j
      where j.call_id = new.id and j.status in ('dialing', 'in_call')
    loop
      perform public.settle_call_job(
        job_id, new.status::text, new.urgent, new.consent_status::text, new.outcome::text
      );
    end loop;
  end if;
  return new;
end;
$$;

create trigger calls_settle_call_job
  after update of status on public.calls
  for each row execute function public.settle_call_job_after_call_end();

-- The dispatcher reports what happened after the claim.
create or replace function public.mark_call_job_placed(p_job_id uuid)
returns void
language sql
security definer
set search_path = public, pg_temp
as $$
  update public.call_jobs set status = 'in_call', updated_at = now()
    where id = p_job_id and status = 'dialing';
$$;

-- A provider error before the call existed. Permanent errors (a bad number, an account
-- restriction) stop the job; others are retried by the trigger when the call is marked failed.
create or replace function public.record_call_job_error(
  p_job_id uuid, p_error text, p_permanent boolean
)
returns void
language sql
security definer
set search_path = public, pg_temp
as $$
  update public.call_jobs
    set last_error = left(p_error, 240),
        status = case when p_permanent then 'failed' else status end,
        updated_at = now()
    where id = p_job_id and status = 'dialing';
$$;

revoke all on function public.outbound_call_cap(uuid) from public, anon, authenticated;
revoke all on function public.expire_outbound_call_slots(uuid) from public, anon, authenticated;
revoke all on function public.reserve_outbound_call_slot(uuid, uuid, integer) from public, anon, authenticated;
revoke all on function public.heartbeat_outbound_call_slot(uuid, integer) from public, anon, authenticated;
revoke all on function public.enqueue_call_jobs(uuid, uuid[], integer) from public, anon, authenticated;
revoke all on function public.claim_call_jobs(integer, text, text, uuid) from public, anon, authenticated;
revoke all on function public.settle_call_job(uuid, text, boolean, text, text) from public, anon, authenticated;
revoke all on function public.recover_orphaned_call_jobs(uuid) from public, anon, authenticated;
revoke all on function public.mark_call_job_placed(uuid) from public, anon, authenticated;
revoke all on function public.record_call_job_error(uuid, text, boolean) from public, anon, authenticated;
grant execute on function public.outbound_call_cap(uuid) to service_role;
grant execute on function public.reserve_outbound_call_slot(uuid, uuid, integer) to service_role;
grant execute on function public.heartbeat_outbound_call_slot(uuid, integer) to service_role;
grant execute on function public.enqueue_call_jobs(uuid, uuid[], integer) to service_role;
grant execute on function public.claim_call_jobs(integer, text, text, uuid) to service_role;
grant execute on function public.mark_call_job_placed(uuid) to service_role;
grant execute on function public.record_call_job_error(uuid, text, boolean) to service_role;

comment on table public.call_jobs is
  'Outbound call queue. One open job per contact; retries are bounded by max_attempts.';
