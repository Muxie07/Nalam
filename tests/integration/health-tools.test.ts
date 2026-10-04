import { describe, expect, it } from 'vitest';
import { buildSystemInstruction } from '../../supabase/functions/_shared/prompt';
import {
  findFacilityTool,
  flagUrgentTool,
  getAdvisoryTool,
  logSymptomsTool,
  type HealthCallContext,
} from '../../supabase/functions/_shared/health-tools';
import {
  MemoryHealthRepository,
  sampleFacility,
  sampleOfficialAdvisory,
} from '../fixtures/memory-health-repository';

const makeCall = (
  consentStatus: HealthCallContext['consentStatus'] = 'given',
): HealthCallContext => ({
  id: 'call-integration',
  userId: 'user-a',
  consentStatus,
  pincode: '613001',
  ward: 'Ward 4',
  district: 'Thanjavur',
});

describe('health tool integration scenarios', () => {
  it('T4 stores symptoms and reads the exact-area facility back', async () => {
    const repository = new MemoryHealthRepository();
    repository.facilityRows = [sampleFacility('613001', 'Pincode PHC')];
    const call = makeCall();
    await logSymptomsTool(repository, call, {
      anyone_with_fever: true,
      affected_people: [
        { relation: 'mother', age_group: 'adult', fever_days: 1, symptoms: ['fever', 'cough'] },
      ],
      red_flag: false,
    });
    const facility = await findFacilityTool(repository, call, { pincode: '613001' });
    expect(repository.symptomReports).toHaveLength(1);
    expect(repository.symptomReports[0].affected_people[0].symptoms).toEqual(['fever', 'cough']);
    expect(facility).toMatchObject({ found: true, facilities: [{ name_en: 'Pincode PHC' }] });
  });

  it('T5 creates an urgent notification record and marks the call urgent', async () => {
    const repository = new MemoryHealthRepository();
    const call = makeCall();
    await flagUrgentTool(repository, call, 'Fever with confusion reported.');
    expect(repository.urgent).toBe(true);
    expect(repository.urgentFlags[0]).toMatchObject({
      call_id: call.id,
      reason: 'Fever with confusion reported.',
    });
  });

  it('T6 returns no disease names when there is no official advisory', async () => {
    const repository = new MemoryHealthRepository();
    repository.advisoryRows = [
      { ...sampleOfficialAdvisory('state', 'Tamil Nadu', 'Demo-only disease'), is_sample: true },
    ];
    const result = await getAdvisoryTool(repository, makeCall(), {}, '2026-10-04');
    expect(result).toEqual({ found: false, diseases: [], issued_on: null, source: null });
    expect(buildSystemInstruction({ name: 'Sample citizen' })).not.toContain('Demo-only disease');
  });

  it('T7 refusal leaves symptom storage empty and does not return advisory facts', async () => {
    const repository = new MemoryHealthRepository();
    repository.advisoryRows = [sampleOfficialAdvisory('state', 'Tamil Nadu')];
    const refused = makeCall('declined');
    expect(await getAdvisoryTool(repository, refused, {}, '2026-10-04')).toMatchObject({
      found: false,
      diseases: [],
    });
    await expect(
      logSymptomsTool(repository, refused, {
        anyone_with_fever: true,
        affected_people: [],
        red_flag: false,
      }),
    ).rejects.toThrow(/without explicit call consent/);
    expect(repository.symptomReports).toHaveLength(0);
  });
});
