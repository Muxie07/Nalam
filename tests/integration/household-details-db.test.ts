// The household details migration on real Postgres (PGlite): area, pincode and members are
// added to symptom_reports with checks that keep bad values out.
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

let db: PGlite;

beforeAll(async () => {
  db = new PGlite();
  // Only the columns the migration touches; the full table is in the initial schema.
  await db.exec('create table public.symptom_reports (id serial primary key);');
  await db.exec(readFileSync('supabase/migrations/202612020012_household_details.sql', 'utf8'));
}, 60_000);

afterAll(async () => db?.close());

describe('household details on symptom reports', () => {
  it('stores area, pincode and members, with an empty member list by default', async () => {
    await db.exec(`insert into public.symptom_reports (area, pincode, members)
      values ('Anna Nagar', '600040', '[{"name":"Ravi","age":45}]')`);
    await db.exec('insert into public.symptom_reports default values');
    const { rows } = await db.query<{ area: string; pincode: string; members: unknown }>(
      'select area, pincode, members from public.symptom_reports order by id',
    );
    expect(rows).toEqual([
      { area: 'Anna Nagar', pincode: '600040', members: [{ name: 'Ravi', age: 45 }] },
      { area: null, pincode: null, members: [] },
    ]);
  });

  it.each([
    ["pincode = '60004'", "insert into public.symptom_reports (pincode) values ('60004')"],
    ["pincode = '012345'", "insert into public.symptom_reports (pincode) values ('012345')"],
    ['members not a list', `insert into public.symptom_reports (members) values ('{"name":"x"}')`],
  ])('rejects %s', async (_label, statement) => {
    await expect(db.exec(statement)).rejects.toThrow(/check constraint/);
  });
});
