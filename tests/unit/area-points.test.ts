import { describe, expect, it } from 'vitest';
import { areaPoints, locateArea } from '../../apps/dashboard/src/area-points';
import { buildMonitoringRows, type MonitoringSymptom } from '../../apps/dashboard/src/monitoring';
import {
  FEVER_ENDING_OTHER,
  FEVER_TIPS,
  FEVER_ENDING_SELF,
  FLUIDS_OTHER,
  FLUIDS_SELF,
  NO_FEVER_ENDING,
  PREVENTION_TIPS,
} from '../../supabase/functions/_shared/web-voice-script';

const call = (id: string) => ({
  id,
  contact_name: id,
  started_at: '2026-12-12T10:00:00Z',
  status: 'completed',
  outcome: 'completed',
  consent_status: 'given',
});
const report = (
  id: string,
  area: string,
  fever: boolean,
  symptoms: string[] = [],
): MonitoringSymptom => ({
  call_id: id,
  area,
  anyone_with_fever: fever,
  affected_people: fever ? [{ fever_days: 2, symptoms: ['fever', ...symptoms] }] : [],
  red_flag: false,
});

describe('surveillance map', () => {
  it('places saved area names, using the first known part', () => {
    expect(locateArea('Anna Nagar')).toEqual([13.0882, 80.2073]);
    expect(locateArea('JB Estate, Avadi')).not.toBeNull();
    expect(locateArea('Nowhere Town')).toBeNull();
  });

  it('colours an area green, orange or red by its most serious call', () => {
    const rows = buildMonitoringRows(
      ['a', 'b', 'c', 'd', 'e'].map(call),
      [
        report('a', 'Anna Nagar', false),
        report('b', 'Arumbakkam', false),
        report('c', 'Arumbakkam', true),
        report('d', 'Adyar', true, ['eye_pain', 'joint_pain', 'vomiting']),
        report('e', 'Nowhere Town', true),
      ],
      [],
      [],
    );
    const { points, unplaced } = areaPoints(rows);
    const tone = Object.fromEntries(points.map((point) => [point.area, point.tone]));
    expect(tone).toEqual({ 'Anna Nagar': 'green', Arumbakkam: 'orange', Adyar: 'red' });
    expect(points.find((point) => point.area === 'Arumbakkam')).toMatchObject({
      calls: 2,
      noFever: 1,
      fever: 1,
    });
    expect(unplaced).toEqual(['Nowhere Town']);
  });

  it('leaves out calls with no saved household record', () => {
    const rows = buildMonitoringRows([call('a')], [], [], []);
    expect(areaPoints(rows).points).toEqual([]);
  });
});

describe('call endings', () => {
  it('give the water and mosquito tips with and without fever', () => {
    expect(NO_FEVER_ENDING).toContain(PREVENTION_TIPS);
    for (const [ending, fluids] of [
      [FEVER_ENDING_SELF, FLUIDS_SELF],
      [FEVER_ENDING_OTHER, FLUIDS_OTHER],
    ]) {
      expect(ending).toContain('doctor');
      expect(ending).toContain(`${fluids} ${FEVER_TIPS}`);
    }
    // "Drink water" and "don't let water collect" are never said back to back.
    expect(FEVER_TIPS.startsWith('இந்த கொசு')).toBe(true);
    expect(FEVER_ENDING_OTHER).toContain('குடிக்க சொல்லுங்க');
  });
});
