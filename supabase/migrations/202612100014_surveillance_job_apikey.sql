-- The Vault key for scheduled jobs is the project's secret API key (sb_secret_...). Supabase's
-- gateway reads that key from the apikey header, so it is sent there too. Everything else is as in
-- 202612100013_schedule_surveillance.sql.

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
      'apikey', service_key,
      'Content-Type', 'application/json'
    ),
    body := '{}'::jsonb
  );
end;
$$;

revoke all on function public.run_compute_clusters() from public, anon, authenticated;
