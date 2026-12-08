/**
 * Admin tool: looks for government facilities missing from the directory with Google Places
 * (New) and writes them as *pending candidates* for review. Nothing found here is ever shown to
 * callers or marked government-owned until an administrator approves it in the dashboard.
 *
 *   GOOGLE_MAPS_API_KEY=... npx tsx scripts/discover-facility-candidates.ts "Anna Nagar" [radius_m]
 *
 * Writes research/chennai-facilities/processed/candidates-<date>.json. Each run costs one Text
 * Search request per call (see docs/HOSPITAL_FINDER.md for pricing).
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import process from 'node:process';
import {
  classifyPlaces,
  GooglePlacesDiscovery,
} from '../supabase/functions/_shared/facility-candidates.ts';
import { createHospitalFinder } from '../supabase/functions/_shared/hospital-finder-setup.ts';
import {
  StaticFacilityDirectory,
  UsageMeter,
} from '../supabase/functions/_shared/hospital-finder.ts';

const DATASET = 'research/chennai-facilities/data/chennai_gov_facilities.json';
const key = process.env.GOOGLE_MAPS_API_KEY;
const [area, radius = '3000'] = process.argv.slice(2);
if (!key || !area) {
  console.error(
    'Usage: GOOGLE_MAPS_API_KEY=... tsx scripts/discover-facility-candidates.ts "<area>" [radius_m]',
  );
  process.exit(1);
}
const json = readFileSync(DATASET, 'utf8');
const finder = createHospitalFinder({
  directory: StaticFacilityDirectory.fromDataset(json),
  googleMapsKey: key,
});
const origin = await finder.geocoder.geocode(area);
if (origin.status !== 'ok') {
  console.error(`Could not place "${area}": ${origin.status}`);
  process.exit(1);
}
const usage = new UsageMeter();
const places = await new GooglePlacesDiscovery(key, usage).search(origin.place, Number(radius));
const all = (JSON.parse(json) as { facilities: Array<Record<string, unknown>> }).facilities.map(
  (f) => ({
    id: String(f.facility_id),
    official_name: String(f.official_name),
    common_name: (f.common_name as string | null) ?? null,
    aliases: (f.aliases as string[]) ?? [],
    lat: (f.lat as number | null) ?? null,
    lng: (f.lng as number | null) ?? null,
  }),
);
const result = classifyPlaces(places, all);
mkdirSync('research/chennai-facilities/processed', { recursive: true });
const file = `research/chennai-facilities/processed/candidates-${new Date().toISOString().slice(0, 10)}.json`;
writeFileSync(
  file,
  JSON.stringify({ area, origin: origin.place, ...result, usage: usage.counts }, null, 1),
);
console.info(
  `${places.length} places: ${result.duplicates.length} already in the directory, ${result.candidates.length} pending review -> ${file}`,
);
