-- Runs call-dispatcher every minute, so queued and retried calls are placed even when no call
-- ends to wake it. Same Vault secrets as compute-clusters (202612100013/14); without them the
-- job does nothing and says so in cron.job_run_details. The dispatcher itself does nothing while
-- TELEPHONY_ENABLED is not true, in mock mode, or outside calling hours.

create extension if not exists pg_cron;
create extension if not exists pg_net;

create or replace function public.run_call_dispatcher()
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  project_url text;
  service_key text;
begin
  -- Skip the HTTP call when nothing is waiting.
  if not exists (
    select 1 from public.call_jobs
    where status = 'queued' and next_attempt_at <= now()
  ) and not exists (
    select 1 from public.call_jobs where status in ('dialing', 'in_call')
  ) then
    return null;
  end if;
  select decrypted_secret into project_url
    from vault.decrypted_secrets where name = 'project_url';
  select decrypted_secret into service_key
    from vault.decrypted_secrets where name = 'service_role_key';
  if project_url is null or service_key is null then
    raise exception 'call-dispatcher not run: project_url or service_role_key missing from Vault';
  end if;
  return net.http_post(
    url := rtrim(project_url, '/') || '/functions/v1/call-dispatcher',
    headers := jsonb_build_object(
      'Authorization', 'Bearer ' || service_key,
      'apikey', service_key,
      'Content-Type', 'application/json'
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 120000
  );
end;
$$;

revoke all on function public.run_call_dispatcher() from public, anon, authenticated;

select cron.unschedule(jobid) from cron.job where jobname = 'call-dispatcher-every-minute';
select cron.schedule('call-dispatcher-every-minute', '* * * * *', 'select public.run_call_dispatcher()');
