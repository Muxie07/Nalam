-- Contract tests for 202611210008_one_active_call_per_contact.sql.
-- Run with `npx supabase test db` once Docker Desktop and the local stack are running.
begin;
create extension if not exists pgtap with schema extensions;
select plan(5);

insert into auth.users (id, aud, role, email, encrypted_password, raw_app_meta_data, raw_user_meta_data)
values ('77777777-7777-4777-8777-777777777777', 'authenticated', 'authenticated',
        'one-active-call@example.invalid', '', '{}'::jsonb, '{}'::jsonb);

insert into public.contacts (id, name, phone, user_id)
values ('66666666-6666-4666-8666-666666666666', 'Fixture', '+919000000001',
        '77777777-7777-4777-8777-777777777777');

insert into public.calls (id, contact_id, status, user_id)
values ('55555555-5555-4555-8555-555555555551', '66666666-6666-4666-8666-666666666666',
        'active', '77777777-7777-4777-8777-777777777777');

select throws_ok(
  $$insert into public.calls (id, contact_id, status, user_id)
    values ('55555555-5555-4555-8555-555555555552', '66666666-6666-4666-8666-666666666666',
            'active', '77777777-7777-4777-8777-777777777777')$$,
  '23505', null, 'a second active call for the same contact is rejected');

update public.calls set status = 'completed' where id = '55555555-5555-4555-8555-555555555551';

select lives_ok(
  $$insert into public.calls (id, contact_id, status, user_id)
    values ('55555555-5555-4555-8555-555555555553', '66666666-6666-4666-8666-666666666666',
            'active', '77777777-7777-4777-8777-777777777777')$$,
  'a new active call is allowed once the previous call ended');

select ok(
  public.reserve_outbound_call_slot('77777777-7777-4777-8777-777777777777',
    '44444444-4444-4444-8444-444444444441', 900),
  'a slot can be reserved with a custom TTL');

select ok(
  (select expires_at <= now() + interval '15 minutes 5 seconds'
     from public.outbound_call_slots where call_id = '44444444-4444-4444-8444-444444444441'),
  'slot expiry follows the requested TTL');

select throws_ok(
  $$select public.reserve_outbound_call_slot('77777777-7777-4777-8777-777777777777',
    '44444444-4444-4444-8444-444444444442', 5)$$,
  '22023', 'invalid_slot_ttl', 'a TTL below 60 seconds is rejected');

select * from finish();
rollback;
