do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'urgent_flags'
    ) then
      alter publication supabase_realtime add table public.urgent_flags;
    end if;
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'outbreak_clusters'
    ) then
      alter publication supabase_realtime add table public.outbreak_clusters;
    end if;
  end if;
end;
$$;
