// A PGlite database with the real migrations applied, for SQL tests. Supabase's auth schema and
// roles are stubbed; pg_cron jobs (0013, 0014, 0016) are skipped because PGlite has no pg_cron.
import { readdirSync, readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';

const SKIPPED = /_(schedule_surveillance|surveillance_job_apikey|schedule_call_dispatcher)\.sql$/;

export async function migratedDatabase(): Promise<PGlite> {
  const db = new PGlite();
  await db.exec(`create schema auth;
    create function auth.uid() returns uuid language sql stable
      as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    create function auth.jwt() returns jsonb language sql stable as $$ select '{}'::jsonb $$;
    create role authenticated; create role anon; create role service_role;
    create table auth.users (id uuid primary key);
    grant usage on schema auth to authenticated, anon, service_role;`);
  for (const file of readdirSync('supabase/migrations').sort()) {
    if (!file.endsWith('.sql') || SKIPPED.test(file)) continue;
    const sql = readFileSync(`supabase/migrations/${file}`, 'utf8')
      // PGlite has gen_random_uuid built in but not the pgcrypto extension.
      .replace(/create extension if not exists pgcrypto;/g, '');
    await db.exec(sql);
  }
  return db;
}
