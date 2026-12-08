-- Contract tests for 202611270009_web_voice_sessions.sql.
-- Run with `npx supabase test db` once Docker Desktop and the local stack are running.
begin;
create extension if not exists pgtap with schema extensions;
select plan(6);

insert into auth.users (id, aud, role, email, encrypted_password, raw_app_meta_data, raw_user_meta_data)
values
  ('11111111-aaaa-4aaa-8aaa-111111111111', 'authenticated', 'authenticated',
   'web-voice-a@example.invalid', '', '{}'::jsonb, '{}'::jsonb),
  ('22222222-bbbb-4bbb-8bbb-222222222222', 'authenticated', 'authenticated',
   'web-voice-b@example.invalid', '', '{}'::jsonb, '{}'::jsonb);

insert into public.web_voice_sessions (id, user_id)
values ('33333333-cccc-4ccc-8ccc-333333333333', '11111111-aaaa-4aaa-8aaa-111111111111');
insert into public.web_voice_turns (session_id, user_id, role, content)
values ('33333333-cccc-4ccc-8ccc-333333333333', '11111111-aaaa-4aaa-8aaa-111111111111',
        'user', 'fixture');

select throws_ok(
  $$insert into public.web_voice_turns (session_id, user_id, role, content)
    values ('33333333-cccc-4ccc-8ccc-333333333333', '22222222-bbbb-4bbb-8bbb-222222222222',
            'user', 'wrong owner')$$,
  '23503', null, 'a turn cannot be attached to another user''s session');

set local role authenticated;
set local request.jwt.claims = '{"sub":"22222222-bbbb-4bbb-8bbb-222222222222","role":"authenticated"}';
select is((select count(*) from public.web_voice_sessions)::int, 0, 'user B sees no sessions of A');
select is((select count(*) from public.web_voice_turns)::int, 0, 'user B sees no turns of A');

set local request.jwt.claims = '{"sub":"11111111-aaaa-4aaa-8aaa-111111111111","role":"authenticated"}';
select is((select count(*) from public.web_voice_turns)::int, 1, 'user A reads own turns');
select throws_ok(
  $$insert into public.web_voice_sessions (user_id)
    values ('11111111-aaaa-4aaa-8aaa-111111111111')$$,
  '42501', null, 'the browser cannot create sessions');
delete from public.web_voice_sessions where id = '33333333-cccc-4ccc-8ccc-333333333333';
select is((select count(*) from public.web_voice_turns)::int, 0,
          'erasing a session removes its transcript');

select * from finish();
rollback;
