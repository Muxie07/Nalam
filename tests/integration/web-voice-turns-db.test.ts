// The web voice transcript migrations on real Postgres (PGlite): turns hold Tamil content plus
// the original words, language and translation status.
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

let db: PGlite;
const SESSION = '22222222-2222-4222-8222-222222222222';
const USER = '11111111-1111-4111-8111-111111111111';

beforeAll(async () => {
  db = new PGlite();
  await db.exec(`create schema auth;
    create function auth.uid() returns uuid language sql stable as $$ select null::uuid $$;
    create role authenticated; create role anon; create role service_role;
    create type public.consent_status as enum ('given', 'declined', 'unknown');
    create table auth.users (id uuid primary key);
    insert into auth.users values ('11111111-1111-4111-8111-111111111111');`);
  for (const file of [
    '202611270009_web_voice_sessions.sql',
    '202611290011_web_voice_turn_translation.sql',
  ])
    await db.exec(readFileSync(`supabase/migrations/${file}`, 'utf8'));
  await db.exec(
    `insert into public.web_voice_sessions (id, user_id) values ('${SESSION}', '${USER}')`,
  );
}, 60_000);

afterAll(async () => db?.close());

describe('web voice turns in Tamil', () => {
  it('stores a translated turn with its original, language and status', async () => {
    await db.exec(`insert into public.web_voice_turns (session_id, user_id, role, content, original_content, source_language, translation_status)
      values ('${SESSION}', '${USER}', 'user', 'என் மகனுக்கு fever இருக்கு', 'मेरे बेटे को बुखार है', 'hi', 'translated')`);
    const { rows } = await db.query(
      'select content, original_content, source_language, translation_status from public.web_voice_turns',
    );
    expect(rows).toEqual([
      {
        content: 'என் மகனுக்கு fever இருக்கு',
        original_content: 'मेरे बेटे को बुखार है',
        source_language: 'hi',
        translation_status: 'translated',
      },
    ]);
  });

  it('still accepts turns stored before translation existed, and rejects bad values', async () => {
    await db.exec(
      `insert into public.web_voice_turns (session_id, user_id, role, content) values ('${SESSION}', '${USER}', 'assistant', 'வணக்கம்')`,
    );
    await expect(
      db.exec(
        `insert into public.web_voice_turns (session_id, user_id, role, content, translation_status) values ('${SESSION}', '${USER}', 'user', 'x', 'maybe')`,
      ),
    ).rejects.toThrow();
    await expect(
      db.exec(
        `insert into public.web_voice_turns (session_id, user_id, role, content, source_language) values ('${SESSION}', '${USER}', 'user', 'x', 'Hindi!')`,
      ),
    ).rejects.toThrow();
  });
});
