/**
 * One monitoring row per phone call: who lives in the house, where, whether anyone has fever,
 * their symptoms and whether it needs attention. Used by the Calls page table and its Excel file.
 * "Possible dengue" is for staff only; the caller is never told.
 */
import { buildXlsx, type Column } from './xlsx';

export type HouseholdMember = { name?: string; age?: number };
export type UnwellPerson = {
  name?: string;
  relation?: string;
  fever_days?: number;
  symptoms?: string[];
};
export type MonitoringSymptom = {
  call_id: string;
  area?: string | null;
  household_size?: number | null;
  members?: HouseholdMember[] | null;
  anyone_with_fever: boolean;
  affected_people: UnwellPerson[];
  red_flag?: boolean;
};
export type MonitoringCall = {
  id: string;
  contact_name: string | null;
  started_at: string;
  status: string;
  outcome: string | null;
  urgent?: boolean;
  /** 'declined' when the person said no to the note: nothing about their health is stored. */
  consent_status?: string | null;
  /** Set only for calls to numbers on the demo recording list. */
  recording_sid?: string | null;
};
export type MonitoringFlag = { call_id: string; reason: string };
export type MonitoringReport = { call_id: string; transcript: string | null };

export type Tone = 'red' | 'orange' | 'green' | 'none';

export interface MonitoringRow {
  callId: string;
  /** ISO start time, for filtering by period. */
  startedAt: string;
  date: string;
  contact: string;
  names: string;
  area: string;
  members: number | null;
  fever: 'Yes' | 'No' | 'Not recorded' | 'Declined to share';
  symptoms: string;
  emergency: string;
  /** Danger sign, possible dengue (staff only), or nothing. */
  emergencyKind: 'danger' | 'possible_dengue' | 'none';
  outcome: string;
  transcript: string;
  /** The call has an audio recording the dashboard can play. */
  recorded: boolean;
}

const SYMPTOM_LABELS: Record<string, string> = {
  fever: 'fever',
  cough: 'cough',
  breathlessness: 'breathing difficulty',
  rash: 'rash',
  joint_pain: 'body / joint pain',
  headache: 'headache',
  eye_pain: 'pain behind the eyes',
  vomiting: 'vomiting',
  loose_stools: 'loose stools',
  bleeding: 'bleeding',
  unusual_sleepiness: 'unusual sleepiness',
};

/**
 * WHO 2009 "probable dengue": fever with at least two of nausea/vomiting, rash, aches and pains,
 * or a warning sign. Only what the caller reported is used; it is a flag for review, not a test.
 */
export function possibleDengue(person: UnwellPerson): boolean {
  const symptoms = new Set(person.symptoms ?? []);
  const hasFever = symptoms.has('fever') || (person.fever_days ?? 0) > 0;
  if (!hasFever) return false;
  const groups = [
    symptoms.has('vomiting'),
    symptoms.has('rash'),
    ['headache', 'eye_pain', 'joint_pain'].some((key) => symptoms.has(key)),
    ['bleeding', 'unusual_sleepiness'].some((key) => symptoms.has(key)),
  ];
  return groups.filter(Boolean).length >= 2;
}

function describePerson(person: UnwellPerson): string {
  const who = [person.name, person.relation && `(${person.relation})`].filter(Boolean).join(' ');
  const symptoms = (person.symptoms ?? []).map((key) => SYMPTOM_LABELS[key] ?? key).join(', ');
  const days = person.fever_days
    ? ` - ${person.fever_days} day${person.fever_days === 1 ? '' : 's'}`
    : '';
  return `${who || 'Someone'}: ${symptoms || 'unwell'}${days}`;
}

function names(report: MonitoringSymptom): string {
  const members = (report.members ?? []).filter(
    (member) => member.name || member.age !== undefined,
  );
  if (members.length)
    return members
      .map((member) =>
        member.age !== undefined ? `${member.name ?? 'Unnamed'} (${member.age})` : member.name,
      )
      .join(', ');
  return report.affected_people
    .map((person) => person.name)
    .filter(Boolean)
    .join(', ');
}

export function buildMonitoringRows(
  calls: MonitoringCall[],
  symptoms: MonitoringSymptom[],
  flags: MonitoringFlag[],
  reports: MonitoringReport[],
): MonitoringRow[] {
  return calls.map((call) => {
    // Reports are loaded newest first; the newest one for a call is its final state.
    const report = symptoms.find((item) => item.call_id === call.id);
    const reasons = flags.filter((flag) => flag.call_id === call.id).map((flag) => flag.reason);
    const danger = reasons.length > 0 || Boolean(report?.red_flag) || Boolean(call.urgent);
    const dengue = !danger && Boolean(report?.affected_people.some(possibleDengue));
    const emergencyKind = danger ? 'danger' : dengue ? 'possible_dengue' : 'none';
    return {
      callId: call.id,
      startedAt: call.started_at,
      date: new Date(call.started_at).toLocaleString('en-IN', {
        dateStyle: 'medium',
        timeStyle: 'short',
      }),
      contact: call.contact_name ?? 'Unknown contact',
      names: report ? names(report) : '',
      area: report?.area ?? '',
      members: report?.household_size ?? (report?.members?.length || null),
      fever: report
        ? report.anyone_with_fever
          ? 'Yes'
          : 'No'
        : call.consent_status === 'declined'
          ? 'Declined to share'
          : 'Not recorded',
      symptoms: report?.affected_people.map(describePerson).join('; ') ?? '',
      emergency:
        emergencyKind === 'danger'
          ? `Yes - danger sign${reasons.length ? `: ${reasons.join('; ')}` : ''}`
          : emergencyKind === 'possible_dengue'
            ? 'Yes - possible dengue (staff only)'
            : report
              ? 'No'
              : '',
      emergencyKind,
      outcome: call.outcome?.replaceAll('_', ' ') ?? call.status,
      transcript: reports.find((item) => item.call_id === call.id)?.transcript ?? '',
      recorded: Boolean(call.recording_sid) && call.consent_status === 'given',
    };
  });
}

/**
 * SAMPLE rows for demo mode only (no database): fictional households that show each colour.
 * Never used with real data.
 */
export function sampleMonitoringRows(): MonitoringRow[] {
  const started = '2026-12-02T06:30:00Z';
  const calls = [1, 2, 3, 4].map((n) => ({
    id: `sample-${n}`,
    contact_name: `SAMPLE household ${n}`,
    started_at: started,
    status: 'completed',
    outcome: n === 4 ? 'urgent_handed_off' : 'completed',
    urgent: n === 4,
  }));
  const base = { red_flag: false };
  return buildMonitoringRows(
    calls,
    [
      {
        ...base,
        call_id: 'sample-1',
        area: 'Velachery',
        household_size: 2,
        members: [
          { name: 'Karthik', age: 30 },
          { name: 'Latha', age: 60 },
        ],
        anyone_with_fever: false,
        affected_people: [],
      },
      {
        ...base,
        call_id: 'sample-2',
        area: 'Anna Nagar',
        household_size: 3,
        members: [
          { name: 'Ravi', age: 45 },
          { name: 'Meena', age: 40 },
          { name: 'Arun', age: 10 },
        ],
        anyone_with_fever: true,
        affected_people: [{ name: 'Meena', relation: 'wife', fever_days: 2, symptoms: ['fever'] }],
      },
      {
        ...base,
        call_id: 'sample-3',
        area: 'Adyar',
        household_size: 4,
        members: [
          { name: 'Suresh', age: 50 },
          { name: 'Priya', age: 46 },
          { name: 'Divya', age: 19 },
          { name: 'Kumar', age: 75 },
        ],
        anyone_with_fever: true,
        affected_people: [
          {
            name: 'Divya',
            relation: 'daughter',
            fever_days: 3,
            symptoms: ['fever', 'eye_pain', 'rash'],
          },
        ],
      },
      {
        ...base,
        call_id: 'sample-4',
        area: 'Perambur',
        household_size: 3,
        members: [
          { name: 'Anand', age: 38 },
          { name: 'Kavya', age: 34 },
          { name: 'Nila', age: 8 },
        ],
        anyone_with_fever: true,
        red_flag: true,
        affected_people: [
          { name: 'Nila', relation: 'daughter', fever_days: 3, symptoms: ['fever', 'bleeding'] },
        ],
      },
    ],
    [{ call_id: 'sample-4', reason: 'Child with fever and bleeding gums' }],
    [
      {
        call_id: 'sample-2',
        transcript:
          'SAMPLE: உதவியாளர்: Hello?\nஅழைப்பாளர்: ஹலோ\n(sample transcript, not a real call)',
      },
    ],
  );
}

/** Fever: orange for yes, green for no, red when fever comes with an emergency. */
export function feverTone(row: MonitoringRow): Tone {
  if (row.fever === 'Yes') return row.emergencyKind === 'none' ? 'orange' : 'red';
  return row.fever === 'No' ? 'green' : 'none';
}

/**
 * Map colour for one call: red for a danger sign or possible dengue, orange for fever,
 * green for a household with no fever, none when nothing was recorded.
 */
export function mapTone(row: MonitoringRow): Tone {
  if (row.emergencyKind !== 'none') return 'red';
  if (row.fever === 'Yes') return 'orange';
  return row.fever === 'No' ? 'green' : 'none';
}

export function emergencyTone(row: MonitoringRow): Tone {
  return row.emergencyKind === 'none' ? 'none' : 'red';
}

const SHEET_COLUMNS: Column[] = [
  { header: 'Date', width: 20 },
  { header: 'Contact', width: 18 },
  { header: 'Area', width: 18 },
  { header: 'Fever', width: 14 },
  { header: 'Symptoms', width: 44 },
  { header: 'Emergency', width: 34 },
  { header: 'Call outcome', width: 16 },
  { header: 'Transcript', width: 90 },
];

/** The monitoring sheet as an Excel workbook, coloured like the dashboard table. */
export function monitoringWorkbook(rows: MonitoringRow[]): Uint8Array {
  return buildXlsx(
    'NALAM calls',
    SHEET_COLUMNS,
    rows.map((row) => [
      { value: row.date },
      { value: row.contact },
      { value: row.area },
      { value: row.fever, tone: feverTone(row) },
      { value: row.symptoms, wrap: true },
      { value: row.emergency, tone: emergencyTone(row) },
      { value: row.outcome },
      { value: row.transcript, wrap: true },
    ]),
  );
}
