-- Runs compute-clusters every hour, so the Surveillance page gets its fever-rate signals.
-- Until now the function was deployed but nothing called it.
--
-- The function needs the service-role key. It is never written here: it is read at run time from
-- Supabase Vault, where it is stored once per project (see docs/GO_LIVE.md):
--   select vault.create_secret('<project url>', 'project_url');
--   select vault.create_secret('<service role key>', 'service_role_key');
-- Without those two secrets the job does nothing and says so in cron.job_run_details.
-- purge-old-recordings is not scheduled: phone calls are not recorded (no audio is stored).

create extension if not exists pg_cron;
create extension if not exists pg_net;

create or replace function public.run_compute_clusters()
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  project_url text;
  service_key text;
begin
  select decrypted_secret into project_url
    from vault.decrypted_secrets where name = 'project_url';
  select decrypted_secret into service_key
    from vault.decrypted_secrets where name = 'service_role_key';
  if project_url is null or service_key is null then
    raise exception 'compute-clusters not run: project_url or service_role_key missing from Vault';
  end if;
  return net.http_post(
    url := rtrim(project_url, '/') || '/functions/v1/compute-clusters',
    headers := jsonb_build_object(
      'Authorization', 'Bearer ' || service_key,
      'Content-Type', 'application/json'
    ),
    body := '{}'::jsonb
  );
end;
$$;

-- Only the scheduler (running as the database owner) may call it.
revoke all on function public.run_compute_clusters() from public, anon, authenticated;

select cron.unschedule(jobid) from cron.job where jobname = 'compute-clusters-hourly';
select cron.schedule('compute-clusters-hourly', '7 * * * *', 'select public.run_compute_clusters()');
