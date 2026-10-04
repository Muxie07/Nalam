drop policy advisories_manage on public.advisories;
create policy advisories_admin_manage on public.advisories for all to authenticated
  using (
    user_id = (select auth.uid())
    and coalesce((auth.jwt() -> 'app_metadata' ->> 'role') = 'admin', false)
  )
  with check (
    user_id = (select auth.uid())
    and coalesce((auth.jwt() -> 'app_metadata' ->> 'role') = 'admin', false)
  );

drop policy facilities_manage on public.facilities;
create policy facilities_admin_manage on public.facilities for all to authenticated
  using (
    user_id = (select auth.uid())
    and coalesce((auth.jwt() -> 'app_metadata' ->> 'role') = 'admin', false)
  )
  with check (
    user_id = (select auth.uid())
    and coalesce((auth.jwt() -> 'app_metadata' ->> 'role') = 'admin', false)
  );
