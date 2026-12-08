export interface HealthCallContext {
  id: string;
  callSid?: string;
  userId: string;
  consentStatus: 'given' | 'declined' | 'unknown';
  recordingSid?: string;
  pincode?: string;
  ward?: string;
  district?: string;
}

export interface AdvisoryRecord extends Record<string, unknown> {
  scope: 'pincode' | 'ward' | 'district' | 'state';
  scope_value: string;
  disease_name_en: string;
  disease_name_ta: string;
  severity: 'info' | 'watch' | 'alert';
  key_symptoms_ta: string;
  prevention_ta: string[];
  issued_on: string;
  valid_until: string;
  source_url: string;
  is_sample: boolean;
}

export interface FacilityRecord extends Record<string, unknown> {
  name_en: string;
  name_ta: string;
  type: 'PHC' | 'CHC' | 'GH' | 'private';
  address_ta: string;
  district: string;
  ward?: string | null;
  pincode?: string | null;
  phone?: string | null;
  open_hours?: string | null;
  is_24x7: boolean;
  is_sample: boolean;
}

export interface SymptomPayload {
  consent_given?: unknown;
  consent_only?: unknown;
  household_size?: unknown;
  area?: unknown;
  pincode?: unknown;
  members?: unknown;
  anyone_with_fever?: unknown;
  affected_people?: unknown;
  travel_history?: unknown;
  stagnant_water_nearby?: unknown;
  water_supply_concern?: unknown;
  red_flag?: unknown;
}

export interface SymptomReportRecord {
  call_id: string;
  household_size: number | null;
  area: string | null;
  pincode: string | null;
  members: Array<{ name?: string; age?: number }>;
  anyone_with_fever: boolean;
  affected_people: Array<{
    name?: string;
    relation?: string;
    age_group?: string;
    fever_days?: number;
    severity_hint?: string;
    symptoms: string[];
  }>;
  travel_history: string | null;
  stagnant_water_nearby: boolean | null;
  water_supply_concern: boolean | null;
  red_flag: boolean;
  user_id: string;
}

export interface HealthToolRepository {
  advisories(
    scope: AdvisoryRecord['scope'],
    value: string,
    date: string,
    userId: string,
  ): Promise<AdvisoryRecord[]>;
  facilities(
    scope: 'pincode' | 'ward' | 'district',
    value: string,
    userId: string,
  ): Promise<FacilityRecord[]>;
  recordConsent(call: HealthCallContext): Promise<void>;
  saveSymptoms(call: HealthCallContext, report: SymptomReportRecord): Promise<void>;
  raiseUrgent(call: HealthCallContext, reason: string): Promise<void>;
}

const URGENT_SYMPTOMS = new Set([
  'fever',
  'cough',
  'breathlessness',
  'rash',
  'joint_pain',
  'headache',
  'eye_pain',
  'vomiting',
  'loose_stools',
  'bleeding',
  'unusual_sleepiness',
]);

function normalizedText(value: unknown, maxLength: number): string | undefined {
  if (typeof value !== 'string') return undefined;
  const result = value
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return result ? result.slice(0, maxLength) : undefined;
}

function exactArea(
  call: HealthCallContext,
  requested: Partial<Record<'pincode' | 'ward' | 'district', unknown>>,
) {
  const values = { pincode: call.pincode, ward: call.ward, district: call.district };
  const requestMatches = Object.entries(requested).every(
    ([key, value]) => value === values[key as keyof typeof values],
  );
  return {
    requestMatches,
    ...values,
  };
}

export async function getAdvisoryTool(
  repository: HealthToolRepository,
  call: HealthCallContext,
  requested: Partial<Record<'pincode' | 'ward' | 'district', unknown>> = {},
  date = indiaDate(),
) {
  const area = exactArea(call, requested);
  if (call.consentStatus !== 'given' || !area.requestMatches) {
    return { found: false, diseases: [], issued_on: null, source: null };
  }
  const scopes: Array<[AdvisoryRecord['scope'], string | undefined]> = [
    ['pincode', area.pincode],
    ['ward', area.ward],
    ['district', area.district],
    ['state', 'Tamil Nadu'],
  ];
  for (const [scope, value] of scopes) {
    if (!value) continue;
    const rows = (await repository.advisories(scope, value, date, call.userId))
      .filter((row) => !row.is_sample && row.scope === scope && row.scope_value === value)
      .sort((a, b) => b.issued_on.localeCompare(a.issued_on));
    if (!rows.length) continue;
    const latestDate = rows[0].issued_on;
    const latest = rows.filter((row) => row.issued_on === latestDate);
    return {
      found: true,
      diseases: latest.map((row) => ({
        name_ta: row.disease_name_ta,
        name_en: row.disease_name_en,
        severity: row.severity,
        key_symptoms_ta: row.key_symptoms_ta,
        prevention_ta: row.prevention_ta,
      })),
      issued_on: latestDate,
      source: latest.map((row) => row.source_url),
      lookup_scope: scope,
    };
  }
  return { found: false, diseases: [], issued_on: null, source: null };
}

export function indiaDate(now = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

export async function findFacilityTool(
  repository: HealthToolRepository,
  call: HealthCallContext,
  requested: Partial<Record<'pincode' | 'ward' | 'district', unknown>> = {},
) {
  const area = exactArea(call, requested);
  if (call.consentStatus !== 'given' || !area.requestMatches)
    return { found: false, facilities: [] };
  const scopes: Array<['pincode' | 'ward' | 'district', string | undefined]> = [
    ['pincode', area.pincode],
    ['ward', area.ward],
    ['district', area.district],
  ];
  const facilityOrder: Record<FacilityRecord['type'], number> = {
    PHC: 0,
    CHC: 1,
    GH: 2,
    private: 3,
  };
  for (const [scope, value] of scopes) {
    if (!value) continue;
    const rows = (await repository.facilities(scope, value, call.userId))
      .filter(
        (row) =>
          !row.is_sample &&
          (scope !== 'pincode' || row.pincode === value) &&
          (scope !== 'ward' || row.ward === value) &&
          (scope !== 'district' || row.district === value),
      )
      .sort(
        (a, b) =>
          facilityOrder[a.type] - facilityOrder[b.type] || Number(b.is_24x7) - Number(a.is_24x7),
      );
    if (!rows.length) continue;
    return {
      found: true,
      lookup_scope: scope,
      facilities: rows.slice(0, 5).map((row) => ({
        name_ta: row.name_ta,
        name_en: row.name_en,
        type: row.type,
        address_ta: row.address_ta,
        phone: row.phone ?? null,
        open_hours: row.open_hours ?? null,
        is_24x7: row.is_24x7,
      })),
    };
  }
  return { found: false, facilities: [] };
}

export async function logSymptomsTool(
  repository: HealthToolRepository,
  call: HealthCallContext,
  payload: SymptomPayload,
) {
  if (
    call.consentStatus === 'declined' ||
    (call.consentStatus !== 'given' && payload.consent_given !== true)
  ) {
    throw new Error('Health data cannot be stored without explicit call consent.');
  }
  if (payload.consent_only === true) {
    if (payload.consent_given !== true)
      throw new TypeError('Explicit recording consent is required.');
    if (call.consentStatus !== 'given') await repository.recordConsent(call);
    return { saved: false, consent_recorded: true, call_id: call.id };
  }
  if (call.consentStatus === 'unknown')
    throw new Error('Start consent-only recording before collecting health information.');
  if (typeof payload.anyone_with_fever !== 'boolean')
    throw new TypeError('anyone_with_fever must be a boolean.');
  if (typeof payload.red_flag !== 'boolean') throw new TypeError('red_flag must be a boolean.');
  if (payload.affected_people !== undefined && !Array.isArray(payload.affected_people)) {
    throw new TypeError('affected_people must be an array.');
  }
  const affected = (Array.isArray(payload.affected_people) ? payload.affected_people : []).slice(
    0,
    20,
  );
  const affectedPeople = affected.map((item) => {
    const person = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>;
    const symptoms = Array.isArray(person.symptoms)
      ? person.symptoms
          .filter(
            (symptom): symptom is string =>
              typeof symptom === 'string' && URGENT_SYMPTOMS.has(symptom),
          )
          .slice(0, 11)
      : [];
    const feverDays = Number(person.fever_days);
    const fever_days =
      Number.isInteger(feverDays) && feverDays >= 0 && feverDays <= 365 ? feverDays : undefined;
    return {
      name: normalizedText(person.name, 60),
      relation: normalizedText(person.relation, 80),
      age_group: normalizedText(person.age_group, 40),
      fever_days,
      severity_hint: ['mild', 'moderate', 'severe', 'unknown'].includes(
        String(person.severity_hint),
      )
        ? String(person.severity_hint)
        : undefined,
      symptoms,
    };
  });
  const members = (Array.isArray(payload.members) ? payload.members : [])
    .slice(0, 20)
    .map((item) => {
      const member = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>;
      const age = Number(member.age);
      return {
        name: normalizedText(member.name, 60),
        age: Number.isInteger(age) && age >= 0 && age <= 120 ? age : undefined,
      };
    });
  // Spoken pincodes arrive as words or with spaces; keep only a valid six-digit Indian pincode.
  const pincode = String(payload.pincode ?? '').replace(/\D/g, '');
  const householdSize = Number(payload.household_size);
  const report: SymptomReportRecord = {
    call_id: call.id,
    household_size:
      Number.isInteger(householdSize) && householdSize >= 1 && householdSize <= 100
        ? householdSize
        : null,
    area: normalizedText(payload.area, 80) ?? null,
    pincode: /^[1-9][0-9]{5}$/.test(pincode) ? pincode : null,
    members: members.filter((member) => member.name || member.age !== undefined),
    anyone_with_fever: payload.anyone_with_fever,
    affected_people: affectedPeople,
    travel_history: normalizedText(payload.travel_history, 500) ?? null,
    stagnant_water_nearby:
      typeof payload.stagnant_water_nearby === 'boolean' ? payload.stagnant_water_nearby : null,
    water_supply_concern:
      typeof payload.water_supply_concern === 'boolean' ? payload.water_supply_concern : null,
    red_flag: payload.red_flag,
    user_id: call.userId,
  };
  if (call.consentStatus !== 'given') await repository.recordConsent(call);
  await repository.saveSymptoms(call, report);
  return { saved: true, call_id: call.id, captured_at: new Date().toISOString() };
}

export async function flagUrgentTool(
  repository: HealthToolRepository,
  call: HealthCallContext,
  reason: unknown,
) {
  const safeReason = normalizedText(reason, 500);
  if (!safeReason) throw new TypeError('A caller-reported urgent reason is required.');
  await repository.raiseUrgent(call, safeReason);
  return { flagged: true, urgent: true, notification_recorded: true };
}
