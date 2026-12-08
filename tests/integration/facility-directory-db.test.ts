// The facility directory migration and generated seed on real Postgres (PGlite, in process),
// with Supabase's auth helpers and roles stubbed. Checks constraints, the recommendable view,
// read access for operators, admin-only writes and the audit log.
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildSeed } from '../../scripts/import-facilities';

const SUPABASE_STUBS = `
  create schema auth;
  create function auth.uid() returns uuid language sql stable as
    $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  create function auth.jwt() returns jsonb language sql stable as
    $$ select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;
  create role authenticated;
  create role anon;
`;

let db: PGlite;

async function as(role: 'admin' | 'operator', sql: string) {
  const claims = JSON.stringify({
    sub: '11111111-1111-4111-8111-111111111111',
    app_metadata: role === 'admin' ? { role: 'admin' } : {},
  });
  await db.exec(
    `set role authenticated; select set_config('request.jwt.claims', '${claims}', false); select set_config('request.jwt.claim.sub', '11111111-1111-4111-8111-111111111111', false);`,
  );
  try {
    return await db.query(sql);
  } finally {
    await db.exec('reset role;');
  }
}

beforeAll(async () => {
  db = new PGlite();
  await db.exec(SUPABASE_STUBS);
  await db.exec(
    readFileSync('supabase/migrations/202611290010_gov_facility_directory.sql', 'utf8'),
  );
  await db.exec(`grant usage on schema public to authenticated, anon;
    grant all on all tables in schema public to authenticated;
    grant usage on all sequences in schema public to authenticated;`);
  const dataset = JSON.parse(
    readFileSync('research/chennai-facilities/data/chennai_gov_facilities.json', 'utf8'),
  );
  const register = readFileSync('research/chennai-facilities/data/source_register.csv', 'utf8')
    .trim()
    .split(/\r?\n/)
    .map((line) =>
      line
        .match(/("([^"]|"")*"|[^,]*)(,|$)/g)!
        .map((cell) => cell.replace(/,$/, '').replace(/^"|"$/g, '').replace(/""/g, '"')),
    );
  await db.exec(buildSeed(dataset, register));
}, 120_000);

afterAll(async () => db?.close());

describe('government facility directory database', () => {
  it('loads every researched facility through the table constraints', async () => {
    const dataset = JSON.parse(
      readFileSync('research/chennai-facilities/data/chennai_gov_facilities.json', 'utf8'),
    );
    const { rows } = await db.query<{ count: number }>(
      'select count(*)::int as count from public.gov_facilities',
    );
    expect(rows[0].count).toBe(dataset.facilities.length);
    const recommendable = dataset.facilities.filter(
      (f: { recommendable: boolean }) => f.recommendable,
    ).length;
    const view = await db.query<{ count: number }>(
      'select count(*)::int as count from public.gov_facilities_recommendable',
    );
    expect(view.rows[0].count).toBe(recommendable);
  });

  it('is idempotent: running the seed again changes nothing', async () => {
    const before = await db.query<{ count: number }>(
      'select count(*)::int as count from public.gov_facility_sources',
    );
    const dataset = JSON.parse(
      readFileSync('research/chennai-facilities/data/chennai_gov_facilities.json', 'utf8'),
    );
    await db.exec(buildSeed(dataset, [['h'], ['S1', 't', 'p', 'u', '', 'undated', 'n']]));
    const after = await db.query<{ count: number }>(
      'select count(*)::int as count from public.gov_facility_sources',
    );
    expect(after.rows[0].count).toBe(before.rows[0].count);
  });

  it('lets signed-in operators read but not change the directory', async () => {
    const read = await as(
      'operator',
      "select official_name from public.gov_facilities where id = 'TN-gph-annanagar'",
    );
    expect(read.rows).toEqual([{ official_name: 'Government Peripheral Hospital, Anna Nagar' }]);
    const update = await as(
      'operator',
      "update public.gov_facilities set phone = '1' where id = 'TN-gph-annanagar' returning id",
    );
    expect(update.rows).toEqual([]);
    await expect(
      as(
        'operator',
        "insert into public.gov_facility_candidates (external_id, discovered_via, name) values ('x', 'test', 'x')",
      ),
    ).rejects.toThrow();
    const log = await as(
      'operator',
      'select count(*)::int as count from public.gov_facility_verification_log',
    );
    expect(log.rows).toEqual([{ count: 0 }]);
  });

  it('lets an administrator verify a record, and logs who changed what', async () => {
    const update = await as(
      'admin',
      "update public.gov_facilities set verification_status = 'verified_official', notes = array['Ownership confirmed by test'] where id = 'TN-kcssh' returning updated_by",
    );
    expect(update.rows).toEqual([{ updated_by: '11111111-1111-4111-8111-111111111111' }]);
    const log = await db.query<{ action: string; actor: string }>(
      "select action, actor from public.gov_facility_verification_log where facility_id = 'TN-kcssh' order by id desc limit 1",
    );
    expect(log.rows[0]).toEqual({
      action: 'UPDATE',
      actor: '11111111-1111-4111-8111-111111111111',
    });
  });

  it('rejects inconsistent coordinates and unknown statuses', async () => {
    await expect(
      db.exec("update public.gov_facilities set lat = null where id = 'TN-gph-annanagar'"),
    ).rejects.toThrow();
    await expect(
      db.exec(
        "update public.gov_facilities set verification_status = 'probably_fine' where id = 'TN-gph-annanagar'",
      ),
    ).rejects.toThrow();
  });
});
