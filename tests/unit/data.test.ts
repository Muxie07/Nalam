import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  canReadOperationalRow,
  computeClusterSignals,
  findFacility,
  resolveAdvisory,
  takeBatch,
  validateContactsCsv,
} from '../../src/domain/data';
import type { Advisory, CallForCluster, Facility } from '../../src/domain/types';

const today = '2026-10-04';
const advisory = (scope: Advisory['scope'], scopeValue: string, nameEn: string): Advisory => ({
  scope,
  scopeValue,
  nameEn,
  nameTa: 'மாதிரி',
  severity: 'watch',
  symptomsTa: 'மாதிரி அறிகுறிகள்',
  preventionTa: [],
  issuedOn: '2026-10-01',
  validUntil: '2026-11-01',
  source: 'official://test',
  isSample: false,
});

describe('area resolution', () => {
  it('uses exact pincode, then ward, district, then state fallback', () => {
    const records = [
      advisory('state', 'Tamil Nadu', 'State'),
      advisory('district', 'Thanjavur', 'District'),
      advisory('ward', 'Ward 4', 'Ward'),
      advisory('pincode', '613001', 'Pincode'),
    ];
    expect(
      resolveAdvisory(records, { pincode: '613001', ward: 'Ward 4', district: 'Thanjavur' }, today)
        ?.nameEn,
    ).toBe('Pincode');
    expect(resolveAdvisory(records, { ward: 'Ward 4', district: 'Thanjavur' }, today)?.nameEn).toBe(
      'Ward',
    );
    expect(resolveAdvisory(records, { district: 'Thanjavur' }, today)?.nameEn).toBe('District');
    expect(resolveAdvisory(records, {}, today)?.nameEn).toBe('State');
  });

  it('ignores expired and sample advisories', () => {
    const expired = { ...advisory('district', 'Thanjavur', 'Expired'), validUntil: '2026-10-03' };
    const sample = { ...advisory('state', 'Tamil Nadu', 'Sample'), isSample: true };
    expect(resolveAdvisory([expired, sample], { district: 'Thanjavur' }, today)).toBeUndefined();
  });

  it('matches only exact area keys and chooses the nearest facility when coordinates exist', () => {
    const facilities: Facility[] = [
      {
        nameEn: 'Far',
        nameTa: 'தொலைவு',
        type: 'PHC',
        addressTa: 'அ',
        district: 'Thanjavur',
        pincode: '613001',
        is24x7: false,
        lat: 11.0,
        lng: 79.0,
        isSample: false,
      },
      {
        nameEn: 'Near',
        nameTa: 'அருகில்',
        type: 'PHC',
        addressTa: 'ஆ',
        district: 'Thanjavur',
        pincode: '613001',
        is24x7: false,
        lat: 10.8,
        lng: 79.1,
        isSample: false,
      },
      {
        nameEn: 'Fake',
        nameTa: 'மாதிரி',
        type: 'PHC',
        addressTa: 'இ',
        district: 'Thanjavur',
        pincode: '613002',
        is24x7: false,
        isSample: true,
      },
    ];
    expect(findFacility(facilities, { pincode: '613001' }, { lat: 10.81, lng: 79.1 })?.nameEn).toBe(
      'Near',
    );
    expect(findFacility(facilities, { pincode: '61300' })).toBeUndefined();
  });
});

describe('contact import', () => {
  it('validates E.164 phones, deduplicates, parses quoted commas, and defaults consent to false', () => {
    const csv =
      'name,phone,district,consent_to_call\n"K. Lakshmi, Sample",+919999999991,Thanjavur,yes\nTest,+919999999991,Thanjavur,true\nBad,123,Thanjavur,true';
    const result = validateContactsCsv(csv);
    expect(result.rows).toHaveLength(1);
    expect(result.rows[0]).toMatchObject({ name: 'K. Lakshmi, Sample', consentToCall: true });
    expect(result.errors).toHaveLength(2);
    expect(validateContactsCsv('name,phone\nTest,+919999999992').rows[0].consentToCall).toBe(false);
  });
});

describe('outbreak signal computation', () => {
  it('requires both configurable rate and minimum fever report thresholds in a 72-hour window', () => {
    const now = new Date('2026-10-04T12:00:00.000Z');
    const calls: CallForCluster[] = Array.from({ length: 20 }, (_, index) => ({
      callId: `call-${index}`,
      district: 'Thanjavur',
      ward: 'Ward 1',
      reachedAt: new Date(now.getTime() - index * 60_000).toISOString(),
      symptomReport: { anyoneWithFever: index < 5 },
    }));
    const result = computeClusterSignals(calls, now, 0.1, 5);
    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({
      feverReports: 5,
      totalReached: 20,
      rate: 0.25,
      label: 'Signal for human review',
    });
    expect(computeClusterSignals(calls.slice(0, 4), now, 0.1, 5)).toHaveLength(0);
    expect(computeClusterSignals(calls, now, 0.3, 5)).toHaveLength(0);
  });

  it('counts only unique calls with a real symptom report inside the window', () => {
    const now = new Date('2026-10-04T12:00:00.000Z');
    const call: CallForCluster = {
      callId: 'same',
      district: 'Salem',
      reachedAt: now.toISOString(),
      symptomReport: { anyoneWithFever: true },
    };
    const stale = { ...call, callId: 'stale', reachedAt: '2026-09-30T00:00:00.000Z' };
    expect(computeClusterSignals([call, call, stale], now, 0, 1)[0].totalReached).toBe(1);
  });
});

describe('tenant access boundary', () => {
  it('prevents user A from reading user B operational rows', () => {
    expect(canReadOperationalRow('user-a', 'user-a')).toBe(true);
    expect(canReadOperationalRow('user-a', 'user-b')).toBe(false);
    const migration = readFileSync(
      resolve(process.cwd(), 'supabase/migrations/202610040001_initial_schema.sql'),
      'utf8',
    );
    expect(migration.match(/enable row level security;/g)?.length).toBeGreaterThanOrEqual(9);
    expect(migration).toContain('user_id = (select auth.uid())');
    const adminMigration = readFileSync(
      resolve(process.cwd(), 'supabase/migrations/202610040004_admin_managed_reference_data.sql'),
      'utf8',
    );
    expect(adminMigration).toContain("auth.jwt() -> 'app_metadata' ->> 'role'");
    expect(adminMigration).toContain("= 'admin'");
  });

  it('keeps seeded facilities, advisories, and contact numbers marked as sample-only', () => {
    const seed = readFileSync(resolve(process.cwd(), 'supabase/seed.sql'), 'utf8');
    expect(seed).toContain('-- SAMPLE DATA, REPLACE WITH OFFICIAL DATA');
    expect(seed).toContain('generate_series(1, 8)');
    expect(seed).toContain('generate_series(1, 200)');
    expect(seed).toContain("'+91' || lpad(n.i::text, 10, '0')");
    expect(seed).toContain('null, true');
  });
});

describe('takeBatch', () => {
  it('caps a request at the server limit and keeps the rest for the next click', () => {
    const ids = Array.from({ length: 30 }, (_, index) => index);
    const { batch, remaining } = takeBatch(ids);
    expect(batch).toHaveLength(25);
    expect(remaining).toEqual([25, 26, 27, 28, 29]);
    expect(takeBatch([1, 2]).remaining).toEqual([]);
  });
});
