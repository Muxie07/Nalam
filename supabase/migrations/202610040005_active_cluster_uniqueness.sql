create unique index if not exists outbreak_clusters_active_area_unique
  on public.outbreak_clusters(user_id, district, (coalesce(ward, '')))
  where status in ('open', 'ack');
