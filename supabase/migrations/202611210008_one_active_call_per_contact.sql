-- One active call per contact, and slot expiry that follows the call time limit.

-- Close stale duplicate active calls (keep the newest per contact) so the index can be built.
update public.calls c
  set status = 'failed', ended_at = coalesce(c.ended_at, now())
  where c.status = 'active'
    and c.contact_id is not null
    and exists (
      select 1 from public.calls newer
      where newer.contact_id = c.contact_id
        and newer.user_id = c.user_id
        and newer.status = 'active'
        and (newer.started_at, newer.id) > (c.started_at, c.id)
    );

create unique index if not exists calls_one_active_per_contact
  on public.calls(user_id, contact_id)
  where status = 'active' and contact_id is not null;

-- Slot TTL becomes a parameter (default keeps the previous 2 hours).
drop function if exists public.reserve_outbound_call_slot(uuid, uuid);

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
  update public.calls
    set status = 'failed', ended_at = now()
    where id in (
      select call_id from public.outbound_call_slots
      where user_id = p_user_id and expires_at <= now()
    ) and status = 'active';
  delete from public.outbound_call_slots
    where user_id = p_user_id and expires_at <= now();
  if (select count(*) from public.outbound_call_slots where user_id = p_user_id) >= 3 then
    return false;
  end if;
  insert into public.outbound_call_slots(user_id, call_id, expires_at)
    values (p_user_id, p_call_id, now() + make_interval(secs => p_ttl_seconds));
  return true;
end;
$$;

revoke all on function public.reserve_outbound_call_slot(uuid, uuid, integer) from public, anon, authenticated;
grant execute on function public.reserve_outbound_call_slot(uuid, uuid, integer) to service_role;
