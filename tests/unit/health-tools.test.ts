import { describe, expect, it } from 'vitest';
import {
  findFacilityTool,
  flagUrgentTool,
  getAdvisoryTool,
  indiaDate,
  logSymptomsTool,
  type HealthCallContext,
} from '../../supabase/functions/_shared/health-tools';
import {
  MemoryHealthRepository,
  sampleFacility,
  sampleOfficialAdvisory,
} from '../fixtures/memory-health-repository';

const call = (): HealthCallContext => ({
  id: 'call-test',
  userId: 'user-a',
  consentStatus: 'given',
  pincode: '613001',
  ward: 'Ward 4',
  district: 'Thanjavur',
});

describe('health tool services', () => {
  it('uses the India-local calendar date for active advisory checks', () => {
    expect(indiaDate(new Date('2026-10-03T19:00:00.000Z'))).toBe('2026-10-04');
  });
  it('resolves an exact current official advisory by pincode, ward, district, then state', async () => {
    const repository = new MemoryHealthRepository();
    repository.advisoryRows = [
      sampleOfficialAdvisory('state', 'Tamil Nadu', 'State disease'),
      sampleOfficialAdvisory('district', 'Thanjavur', 'District disease'),
      sampleOfficialAdvisory('ward', 'Ward 4', 'Ward disease'),
      sampleOfficialAdvisory('pincode', '613001', 'Pincode disease'),
      { ...sampleOfficialAdvisory('pincode', '613001', 'Sample disease'), is_sample: true },
    ];
    expect(
      (await getAdvisoryTool(repository, call(), {}, '2026-10-04')).diseases.map((d) => d.name_en),
    ).toEqual(['Pincode disease']);
    expect(
      (await getAdvisoryTool(repository, call(), { pincode: '613999' }, '2026-10-04')).found,
    ).toBe(false);
    const withoutPincode = call();
    withoutPincode.pincode = undefined;
    expect(
      (await getAdvisoryTool(repository, withoutPincode, {}, '2026-10-04')).diseases[0].name_en,
    ).toBe('Ward disease');
    const noWard = call();
    noWard.pincode = undefined;
    noWard.ward = undefined;
    expect((await getAdvisoryTool(repository, noWard, {}, '2026-10-04')).diseases[0].name_en).toBe(
      'District disease',
    );
    expect(
      (await getAdvisoryTool(new MemoryHealthRepository(), call(), {}, '2026-10-04')).found,
    ).toBe(false);
  });

  it('returns only exact non-sample facilities and never crosses a caller-supplied location key', async () => {
    const repository = new MemoryHealthRepository();
    repository.facilityRows = [
      sampleFacility('613001', 'Exact PHC'),
      sampleFacility('613002', 'Other PHC'),
      sampleFacility('613001', 'Sample PHC', true),
    ];
    const result = await findFacilityTool(repository, call(), { pincode: '613001' });
    expect(result.facilities.map((item) => item.name_en)).toEqual(['Exact PHC']);
    expect(await findFacilityTool(repository, call(), { pincode: '600001' })).toEqual({
      found: false,
      facilities: [],
    });
  });

  it('requires explicit consent, validates fields, and immediately stores a truthful symptom report', async () => {
    const repository = new MemoryHealthRepository();
    const person = call();
    person.consentStatus = 'unknown';
    await logSymptomsTool(repository, person, { consent_given: true, consent_only: true });
    await logSymptomsTool(repository, person, {
      household_size: 3,
      anyone_with_fever: true,
      affected_people: [
        { relation: 'child', age_group: 'under 5', fever_days: 2, symptoms: ['fever', 'made_up'] },
      ],
      travel_history: 'No travel',
      stagnant_water_nearby: false,
      water_supply_concern: true,
      red_flag: false,
    });
    expect(repository.symptomReports).toHaveLength(1);
    expect(repository.symptomReports[0]).toMatchObject({
      household_size: 3,
      anyone_with_fever: true,
      affected_people: [
        { relation: 'child', age_group: 'under 5', fever_days: 2, symptoms: ['fever'] },
      ],
      red_flag: false,
    });
    expect(person.consentStatus).toBe('given');
    await expect(
      logSymptomsTool(
        repository,
        { ...person, consentStatus: 'declined' },
        {
          anyone_with_fever: true,
          affected_people: [],
          red_flag: false,
        },
      ),
    ).rejects.toThrow(/without explicit call consent/);
    expect(repository.symptomReports).toHaveLength(1);
  });

  it('stores the area, a valid pincode and the household members as told', async () => {
    const repository = new MemoryHealthRepository();
    const person = call();
    await logSymptomsTool(repository, person, {
      area: '  Anna Nagar ',
      pincode: '600 040',
      household_size: 3,
      members: [{ name: 'Ravi', age: 45 }, { name: 'Meena', age: '40' }, { age: 300 }, 'junk'],
      anyone_with_fever: true,
      affected_people: [{ name: 'Meena', relation: 'wife', fever_days: 2, symptoms: ['fever'] }],
      red_flag: false,
    });
    expect(repository.symptomReports[0]).toMatchObject({
      area: 'Anna Nagar',
      pincode: '600040',
      members: [
        { name: 'Ravi', age: 45 },
        { name: 'Meena', age: 40 },
      ],
      affected_people: [{ name: 'Meena', relation: 'wife', fever_days: 2, symptoms: ['fever'] }],
    });
    await logSymptomsTool(repository, person, {
      pincode: '12345',
      anyone_with_fever: false,
      red_flag: false,
    });
    // A pincode that is not six digits starting 1-9 is left empty, never guessed.
    expect(repository.symptomReports.at(-1)).toMatchObject({
      pincode: null,
      area: null,
      members: [],
    });
  });

  it('records explicit recording consent before the survey without creating a symptom report', async () => {
    const repository = new MemoryHealthRepository();
    const person = call();
    person.consentStatus = 'unknown';
    const result = await logSymptomsTool(repository, person, {
      consent_given: true,
      consent_only: true,
    });
    expect(result).toMatchObject({ saved: false, consent_recorded: true });
    expect(person.consentStatus).toBe('given');
    expect(repository.symptomReports).toHaveLength(0);
  });

  it('flags urgent calls and writes one notification record for the dashboard', async () => {
    const repository = new MemoryHealthRepository();
    const result = await flagUrgentTool(repository, call(), 'Caller reports breathing difficulty.');
    await flagUrgentTool(repository, call(), 'Caller reports breathing difficulty.');
    expect(result).toMatchObject({ flagged: true, urgent: true, notification_recorded: true });
    expect(repository.urgent).toBe(true);
    expect(repository.urgentFlags).toHaveLength(1);
  });
});
