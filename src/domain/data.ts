import type { Advisory, CallForCluster, ClusterSignal, ContactCsvRow, Facility } from './types';

function exactActive(
  advisories: Advisory[],
  scope: Advisory['scope'],
  value: string,
  date: string,
) {
  return advisories
    .filter(
      (item) =>
        !item.isSample &&
        item.scope === scope &&
        item.scopeValue === value &&
        item.issuedOn <= date &&
        item.validUntil >= date,
    )
    .sort((a, b) => b.issuedOn.localeCompare(a.issuedOn))[0];
}

export function resolveAdvisory(
  advisories: Advisory[],
  area: { pincode?: string; ward?: string; district?: string },
  date = new Date().toISOString().slice(0, 10),
): Advisory | undefined {
  const candidates: Array<[Advisory['scope'], string | undefined]> = [
    ['pincode', area.pincode],
    ['ward', area.ward],
    ['district', area.district],
    ['state', 'Tamil Nadu'],
  ];
  for (const [scope, value] of candidates) {
    if (!value) continue;
    const match = exactActive(advisories, scope, value, date);
    if (match) return match;
  }
  return undefined;
}

function distanceKm(a: Facility, point?: { lat: number; lng: number }): number {
  if (!point || a.lat === undefined || a.lng === undefined) return Number.POSITIVE_INFINITY;
  const radians = (degrees: number) => (degrees * Math.PI) / 180;
  const dLat = radians(a.lat - point.lat);
  const dLng = radians(a.lng - point.lng);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(radians(point.lat)) * Math.cos(radians(a.lat)) * Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

export function findFacility(
  facilities: Facility[],
  area: { pincode?: string; ward?: string; district?: string },
  point?: { lat: number; lng: number },
): Facility | undefined {
  const candidates = facilities.filter((item) => !item.isSample);
  const exact = area.pincode
    ? candidates.filter((item) => item.pincode === area.pincode)
    : area.ward
      ? candidates.filter((item) => item.ward === area.ward)
      : area.district
        ? candidates.filter((item) => item.district === area.district)
        : [];
  return exact.sort((a, b) => distanceKm(a, point) - distanceKm(b, point))[0];
}

export interface CsvValidation {
  rows: ContactCsvRow[];
  errors: Array<{ line: number; reason: string }>;
}

function parseCsv(text: string): string[][] {
  const table: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i += 1) {
    const char = text[i];
    if (char === '"') {
      if (quoted && text[i + 1] === '"') {
        cell += '"';
        i += 1;
      } else {
        quoted = !quoted;
      }
    } else if (char === ',' && !quoted) {
      row.push(cell.trim());
      cell = '';
    } else if ((char === '\n' || char === '\r') && !quoted) {
      if (char === '\r' && text[i + 1] === '\n') i += 1;
      row.push(cell.trim());
      if (row.some(Boolean)) table.push(row);
      row = [];
      cell = '';
    } else {
      cell += char;
    }
  }
  if (quoted) throw new Error('CSV contains an unterminated quoted field.');
  row.push(cell.trim());
  if (row.some(Boolean)) table.push(row);
  return table;
}

export function validateContactsCsv(text: string, existingPhones: string[] = []): CsvValidation {
  let parsed: string[][];
  try {
    parsed = parseCsv(text);
  } catch (error) {
    return { rows: [], errors: [{ line: 1, reason: String(error) }] };
  }
  if (parsed.length < 2)
    return { rows: [], errors: [{ line: 1, reason: 'No contact rows found.' }] };
  const headers = parsed[0].map((header) => header.toLowerCase());
  const required = ['name', 'phone'];
  const missing = required.filter((header) => !headers.includes(header));
  if (missing.length)
    return { rows: [], errors: [{ line: 1, reason: `Missing columns: ${missing.join(', ')}` }] };
  const col = (name: string) => headers.indexOf(name);
  const seen = new Set(existingPhones.map((phone) => phone.replace(/[\s()-]/g, '')));
  const rows: ContactCsvRow[] = [];
  const errors: CsvValidation['errors'] = [];
  parsed.slice(1).forEach((cells, index) => {
    const line = index + 2;
    const name = cells[col('name')]?.trim() ?? '';
    const phone = (cells[col('phone')] ?? '').replace(/[\s()-]/g, '');
    if (!name || !/^\+[1-9]\d{7,14}$/.test(phone)) {
      errors.push({ line, reason: !name ? 'Name is required.' : 'Phone must be in E.164 format.' });
      return;
    }
    if (seen.has(phone)) {
      errors.push({ line, reason: 'Duplicate phone number; row skipped.' });
      return;
    }
    seen.add(phone);
    const consentText = (cells[col('consent_to_call')] ?? '').toLowerCase();
    rows.push({
      name,
      phone,
      pincode: cells[col('pincode')] || undefined,
      ward: cells[col('ward')] || undefined,
      district: cells[col('district')] || undefined,
      preferredLanguage: cells[col('preferred_language')] === 'en' ? 'en' : 'ta',
      consentToCall: ['true', 'yes', '1'].includes(consentText),
    });
  });
  return { rows, errors };
}

export function computeClusterSignals(
  calls: CallForCluster[],
  now = new Date(),
  threshold = 0.1,
  minimumReports = 5,
): ClusterSignal[] {
  const start = new Date(now.getTime() - 72 * 60 * 60 * 1000);
  const groups = new Map<string, CallForCluster[]>();
  const uniqueCalls = new Set<string>();
  for (const call of calls) {
    const date = new Date(call.reachedAt);
    if (!call.symptomReport || date < start || date > now || uniqueCalls.has(call.callId)) continue;
    uniqueCalls.add(call.callId);
    const key = `${call.district}\u0000${call.ward ?? ''}`;
    groups.set(key, [...(groups.get(key) ?? []), call]);
  }
  return [...groups.entries()].flatMap(([key, rows]) => {
    const feverReports = rows.filter((call) => call.symptomReport?.anyoneWithFever).length;
    const rate = rows.length ? feverReports / rows.length : 0;
    if (feverReports < minimumReports || rate < threshold) return [];
    const [district, ward] = key.split('\u0000');
    return [
      {
        district,
        ward: ward || undefined,
        windowStart: start.toISOString(),
        windowEnd: now.toISOString(),
        feverReports,
        totalReached: rows.length,
        rate,
        status: 'open' as const,
        label: 'Signal for human review' as const,
      },
    ];
  });
}

export function canReadOperationalRow(userId: string, rowUserId: string): boolean {
  return userId === rowUserId;
}
