import { describe, expect, it } from 'vitest';
import {
  buildMonitoringRows,
  emergencyTone,
  feverTone,
  monitoringWorkbook,
  possibleDengue,
  type MonitoringSymptom,
} from '../../apps/dashboard/src/monitoring';
import { columnName, crc32 } from '../../apps/dashboard/src/xlsx';

const call = (id: string, urgent = false) => ({
  id,
  contact_name: `Contact ${id}`,
  started_at: '2026-12-02T07:00:00Z',
  status: 'completed',
  outcome: urgent ? 'urgent_handed_off' : 'completed',
  urgent,
});
const report = (callId: string, extra: Partial<MonitoringSymptom> = {}): MonitoringSymptom => ({
  call_id: callId,
  area: 'Anna Nagar',
  household_size: 2,
  members: [
    { name: 'Ravi', age: 45 },
    { name: 'Meena', age: 40 },
  ],
  anyone_with_fever: false,
  affected_people: [],
  red_flag: false,
  ...extra,
});

/** Reads the files out of an uncompressed ZIP, checking each one's CRC. */
function unzip(bytes: Uint8Array): Record<string, string> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const files: Record<string, string> = {};
  let at = 0;
  while (view.getUint32(at, true) === 0x04034b50) {
    const crc = view.getUint32(at + 14, true);
    const size = view.getUint32(at + 18, true);
    const nameLength = view.getUint16(at + 26, true);
    const name = new TextDecoder().decode(bytes.subarray(at + 30, at + 30 + nameLength));
    const data = bytes.subarray(at + 30 + nameLength, at + 30 + nameLength + size);
    expect(crc32(data)).toBe(crc);
    files[name] = new TextDecoder().decode(data);
    at += 30 + nameLength + size;
  }
  return files;
}

describe('possible dengue (staff only)', () => {
  it('needs fever plus two symptom groups', () => {
    expect(possibleDengue({ symptoms: ['fever', 'eye_pain', 'rash'] })).toBe(true);
    expect(possibleDengue({ fever_days: 2, symptoms: ['vomiting', 'joint_pain'] })).toBe(true);
    // Aches and pains count as one group.
    expect(possibleDengue({ symptoms: ['fever', 'headache', 'eye_pain'] })).toBe(false);
    expect(possibleDengue({ symptoms: ['rash', 'vomiting'] })).toBe(false);
    expect(possibleDengue({ symptoms: ['fever'] })).toBe(false);
  });
});

describe('household monitoring rows', () => {
  const rows = buildMonitoringRows(
    [call('well'), call('fever'), call('dengue'), call('danger', true), call('none')],
    [
      report('well'),
      report('fever', {
        anyone_with_fever: true,
        affected_people: [{ name: 'Meena', relation: 'wife', fever_days: 2, symptoms: ['fever'] }],
      }),
      report('dengue', {
        anyone_with_fever: true,
        affected_people: [{ name: 'Ravi', symptoms: ['fever', 'eye_pain', 'rash'] }],
      }),
      report('danger', {
        anyone_with_fever: true,
        red_flag: true,
        affected_people: [{ name: 'Ravi', symptoms: ['fever', 'bleeding'] }],
      }),
    ],
    [{ call_id: 'danger', reason: 'Bleeding gums' }],
    [{ call_id: 'fever', transcript: 'உதவியாளர்: Hello?' }],
  );
  const byId = Object.fromEntries(rows.map((row) => [row.callId, row]));

  it('fills the columns from the saved report', () => {
    expect(byId.well).toMatchObject({
      names: 'Ravi (45), Meena (40)',
      area: 'Anna Nagar',
      members: 2,
      fever: 'No',
      emergency: 'No',
    });
    expect(byId.fever.symptoms).toBe('Meena (wife): fever - 2 days');
    expect(byId.fever.transcript).toBe('உதவியாளர்: Hello?');
    expect(byId.none).toMatchObject({ fever: 'Not recorded', emergency: '', names: '' });
    const declined = buildMonitoringRows(
      [
        {
          id: 'd',
          contact_name: 'A',
          started_at: '2026-12-09T15:52:00Z',
          status: 'completed',
          outcome: 'completed',
          consent_status: 'declined',
        },
      ],
      [],
      [],
      [],
    );
    expect(declined[0]).toMatchObject({ fever: 'Declined to share', transcript: '' });
  });

  it('colours fever green, orange, or red with an emergency; emergencies are red', () => {
    expect([byId.well, byId.fever, byId.dengue, byId.danger, byId.none].map(feverTone)).toEqual([
      'green',
      'orange',
      'red',
      'red',
      'none',
    ]);
    expect(byId.dengue.emergency).toBe('Yes - possible dengue (staff only)');
    expect(byId.danger.emergency).toBe('Yes - danger sign: Bleeding gums');
    expect(emergencyTone(byId.dengue)).toBe('red');
    expect(emergencyTone(byId.fever)).toBe('none');
  });

  it('writes a valid Excel file with the same colours', () => {
    const files = unzip(monitoringWorkbook(rows));
    expect(Object.keys(files)).toEqual([
      '[Content_Types].xml',
      '_rels/.rels',
      'xl/workbook.xml',
      'xl/_rels/workbook.xml.rels',
      'xl/styles.xml',
      'xl/worksheets/sheet1.xml',
    ]);
    const sheet = files['xl/worksheets/sheet1.xml'];
    expect(sheet).toContain('<t xml:space="preserve">Fever</t>');
    // Row 2 is "well": fever cell D2 green (style 3). Row 3 fever orange (2). Row 5 red (4).
    expect(sheet).toContain('<c r="D2" s="3" t="inlineStr"><is><t xml:space="preserve">No</t>');
    expect(sheet).toContain('<c r="D3" s="2" t="inlineStr"><is><t xml:space="preserve">Yes</t>');
    expect(sheet).toContain('<c r="D5" s="4" t="inlineStr">');
    expect(sheet).toContain('<c r="F5" s="4" t="inlineStr">');
    expect(sheet).toContain('Hello?');
    expect(columnName(0)).toBe('A');
    expect(columnName(26)).toBe('AA');
  });
});
