/**
 * Supplementary discovery with Google Places API (New). Results are only candidates for an
 * administrator to review: they are never returned to callers and never labelled government
 * facilities. Places that match a directory record are reported as duplicates.
 */
import { distanceKm, type Place, type UsageMeter } from './hospital-finder.ts';

export interface ExternalPlace {
  external_id: string;
  name: string;
  address: string | null;
  lat: number;
  lng: number;
}

export interface DirectoryEntry {
  id: string;
  official_name: string;
  common_name: string | null;
  aliases?: string[];
  lat: number | null;
  lng: number | null;
}

const STOP_WORDS = new Set([
  'government',
  'govt',
  'hospital',
  'hosp',
  'the',
  'of',
  'and',
  'for',
  'chennai',
  'tamil',
  'nadu',
  'tn',
  'gh',
  'general',
  'centre',
  'center',
  'health',
  'urban',
  'primary',
  'uphc',
  'phc',
]);

function tokens(name: string): Set<string> {
  return new Set(
    name
      .toLowerCase()
      .replace(/[^a-z0-9 ]+/g, ' ')
      .split(/\s+/)
      .filter((word) => word.length > 1 && !STOP_WORDS.has(word)),
  );
}

export function nameSimilarity(a: string, b: string): number {
  const left = tokens(a);
  const right = tokens(b);
  if (!left.size || !right.size) return 0;
  const shared = [...left].filter((word) => right.has(word)).length;
  return shared / Math.min(left.size, right.size);
}

/** The directory record an external place refers to, or null if it may be new. */
export function matchDirectory(place: ExternalPlace, directory: DirectoryEntry[]): string | null {
  let best: { id: string; score: number } | null = null;
  for (const entry of directory) {
    if (entry.lat === null || entry.lng === null) continue;
    const km = distanceKm(place.lat, place.lng, entry.lat, entry.lng);
    const names = [entry.official_name, entry.common_name ?? '', ...(entry.aliases ?? [])];
    const similarity = Math.max(...names.map((name) => nameSimilarity(place.name, name)));
    // Same spot, or a clearly similar name nearby (directory positions can be approximate).
    const score = km < 0.15 ? 1 : km < 2 && similarity >= 0.6 ? similarity : 0;
    if (score && (!best || score > best.score)) best = { id: entry.id, score };
  }
  return best?.id ?? null;
}

export function classifyPlaces(places: ExternalPlace[], directory: DirectoryEntry[]) {
  const seen = new Set<string>();
  const duplicates: Array<{ place: ExternalPlace; facility_id: string }> = [];
  const candidates: Array<ExternalPlace & { status: 'pending'; ownership: 'unverified' }> = [];
  for (const place of places) {
    if (seen.has(place.external_id)) continue;
    seen.add(place.external_id);
    const facility = matchDirectory(place, directory);
    if (facility) duplicates.push({ place, facility_id: facility });
    else candidates.push({ ...place, status: 'pending', ownership: 'unverified' });
  }
  return { duplicates, candidates };
}

export class GooglePlacesDiscovery {
  constructor(
    private readonly apiKey: string,
    private readonly usage: UsageMeter,
    private readonly fetcher: typeof fetch = fetch,
  ) {}
  async search(
    origin: Pick<Place, 'lat' | 'lng'>,
    radiusMetres: number,
    query = 'government hospital',
  ) {
    this.usage.add('google_places_text_search');
    const response = await this.fetcher('https://places.googleapis.com/v1/places:searchText', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Goog-Api-Key': this.apiKey,
        // Only the fields needed. Name, address and location put this in the Text Search Pro
        // SKU (5,000 free a month, then about $32 per 1,000; checked 2026-11-29).
        'X-Goog-FieldMask': 'places.id,places.displayName,places.formattedAddress,places.location',
      },
      body: JSON.stringify({
        textQuery: query,
        maxResultCount: 20,
        locationBias: {
          circle: { center: { latitude: origin.lat, longitude: origin.lng }, radius: radiusMetres },
        },
      }),
      signal: AbortSignal.timeout(8_000),
    });
    if (!response.ok) throw new Error(`Places search failed (${response.status})`);
    const body = (await response.json()) as {
      places?: Array<{
        id: string;
        displayName?: { text?: string };
        formattedAddress?: string;
        location?: { latitude: number; longitude: number };
      }>;
    };
    return (body.places ?? [])
      .filter((place) => place.location && place.displayName?.text)
      .map<ExternalPlace>((place) => ({
        external_id: `google:${place.id}`,
        name: place.displayName?.text ?? '',
        address: place.formattedAddress ?? null,
        lat: place.location!.latitude,
        lng: place.location!.longitude,
      }));
  }
}
