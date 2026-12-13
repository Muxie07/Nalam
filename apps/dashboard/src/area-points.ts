/**
 * Groups call reports by the area the caller named and places each area on the map, using the
 * same OpenStreetMap place list the phone agent matches areas against. Only calls with a saved
 * household record are counted; nothing is inferred.
 */
import { CHENNAI_AREAS } from '../../../supabase/functions/_shared/chennai-areas.ts';
import { mapTone, type MonitoringRow, type Tone } from './monitoring';

export interface AreaPoint {
  area: string;
  lat: number;
  lng: number;
  calls: number;
  noFever: number;
  fever: number;
  /** Danger sign or possible dengue. */
  serious: number;
  tone: Exclude<Tone, 'none'>;
  /** Each call behind the point ("13 Dec 2026, 5:20 pm · Contact"), so staff can check it. */
  sources: string[];
}

const PLACES = new Map(CHENNAI_AREAS.map(([name, , lat, lng]) => [name.toLowerCase(), [lat, lng]]));
const RANK: Record<Tone, number> = { none: 0, green: 1, orange: 2, red: 3 };

/** Coordinates for a saved area such as "Anna Nagar" or "JB Estate, Avadi" (first known part). */
export function locateArea(area: string): [number, number] | null {
  for (const part of area.split(',')) {
    const found = PLACES.get(part.trim().toLowerCase());
    if (found) return [found[0], found[1]];
  }
  return null;
}

/** One point per named area, coloured by the most serious call there. */
export function areaPoints(rows: MonitoringRow[]): { points: AreaPoint[]; unplaced: string[] } {
  const byArea = new Map<string, AreaPoint>();
  const unplaced = new Set<string>();
  for (const row of rows) {
    const tone = mapTone(row);
    const area = row.area.trim();
    if (tone === 'none' || !area) continue;
    const place = locateArea(area);
    if (!place) {
      unplaced.add(area);
      continue;
    }
    const point = byArea.get(area) ?? {
      area,
      lat: place[0],
      lng: place[1],
      calls: 0,
      noFever: 0,
      fever: 0,
      serious: 0,
      tone: 'green',
      sources: [],
    };
    point.calls += 1;
    point.sources.push(`${row.date} · ${row.contact}`);
    if (tone === 'green') point.noFever += 1;
    if (tone === 'orange') point.fever += 1;
    if (tone === 'red') point.serious += 1;
    if (RANK[tone] > RANK[point.tone]) point.tone = tone;
    byArea.set(area, point);
  }
  const points = [...byArea.values()].sort(
    (a, b) => RANK[b.tone] - RANK[a.tone] || b.calls - a.calls,
  );
  return { points, unplaced: [...unplaced].sort() };
}
