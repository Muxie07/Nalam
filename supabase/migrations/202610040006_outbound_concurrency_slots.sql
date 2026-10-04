create table public.outbound_call_slots (
  call_id uuid primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '2 hours')
);

alter table public.outbound_call_slots enable row level security;
revoke all on public.outbound_call_slots from anon, authenticated;
grant all on public.outbound_call_slots to service_role;

create or replace function public.reserve_outbound_call_slot(p_user_id uuid, p_call_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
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
  insert into public.outbound_call_slots(user_id, call_id) values (p_user_id, p_call_id);
  return true;
end;
$$;

create or replace function public.release_outbound_call_slot(p_call_id uuid)
returns void
language sql
security definer
set search_path = public, pg_temp
as $$
  delete from public.outbound_call_slots where call_id = p_call_id;
$$;

revoke all on function public.reserve_outbound_call_slot(uuid, uuid) from public, anon, authenticated;
revoke all on function public.release_outbound_call_slot(uuid) from public, anon, authenticated;
grant execute on function public.reserve_outbound_call_slot(uuid, uuid) to service_role;
grant execute on function public.release_outbound_call_slot(uuid) to service_role;

create or replace function public.release_outbound_slot_after_call_end()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if tg_op = 'DELETE' then
    delete from public.outbound_call_slots where call_id = old.id;
    return old;
  end if;
  if old.status = 'active' and new.status <> 'active' then
    delete from public.outbound_call_slots where call_id = new.id;
  end if;
  return new;
end;
$$;

create trigger calls_release_outbound_slot
  after update of status or delete on public.calls
  for each row execute function public.release_outbound_slot_after_call_end();
