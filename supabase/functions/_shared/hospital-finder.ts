/**
 * find_nearby_government_hospitals: nearest verified government healthcare facilities for a
 * caller's stated locality, landmark, address or (with permission) GPS position.
 *
 * - Ownership comes only from the maintained directory (gov_facilities / research dataset).
 *   External search results never become recommendations here.
 * - Only the place text (or coordinates) is sent to a geocoder or router: never symptoms,
 *   names or anything else from the call.
 * - Google Geocoding / Routes are used when GOOGLE_MAPS_API_KEY is set; otherwise
 *   OpenStreetMap Nominatim (rate limited, cached), then the directory's own locality names.
 */

export interface DirectoryFacility {
  id: string;
  official_name: string;
  common_name: string | null;
  category: string;
  address: string | null;
  locality: string | null;
  zone: string | null;
  pincode: string | null;
  lat: number;
  lng: number;
  coordinate_accuracy: string;
  phone: string | null;
  emergency_24x7: string;
  site_id: string | null;
  in_gcc: boolean;
}

export interface FacilityDirectory {
  recommendable(): Promise<DirectoryFacility[]>;
}

export interface Place {
  lat: number;
  lng: number;
  label: string;
  /** How precisely the caller's position is known. */
  precision: 'gps' | 'address' | 'landmark' | 'locality';
  source: 'google' | 'openstreetmap' | 'directory' | 'gps';
}

export type GeocodeResult =
  | { status: 'ok'; place: Place }
  | { status: 'ambiguous'; options: string[] }
  | { status: 'not_found' }
  | { status: 'unavailable'; reason: string };

export interface Geocoder {
  readonly name: string;
  /** `near`: where the directory has facilities of that locality, to pick between namesakes. */
  geocode(text: string, near?: { lat: number; lng: number }): Promise<GeocodeResult>;
}

export interface TravelEstimate {
  distance_km: number;
  duration_min: number;
}

export interface RouteService {
  travel(origin: Place, destinations: DirectoryFacility[]): Promise<Array<TravelEstimate | null>>;
}

type Fetch = typeof fetch;

/** Greater Chennai and its immediate surroundings; results outside are rejected. */
export const CHENNAI_BOUNDS = { south: 12.75, north: 13.35, west: 79.95, east: 80.36 };
/** General hospitals: the right place for a fever or an unwell family member. */
const HOSPITAL_CATEGORIES = new Set(['A', 'B', 'C']);
const PRIMARY_CATEGORIES = new Set(['G', 'H']);
export const CATEGORY_LABELS: Record<string, { en: string; ta: string }> = {
  A: { en: 'Government hospital', ta: 'அரசு மருத்துவமனை' },
  B: { en: 'Government medical college hospital', ta: 'அரசு மருத்துவக் கல்லூரி மருத்துவமனை' },
  C: { en: 'Government peripheral hospital', ta: 'அரசு புறநகர் மருத்துவமனை' },
  D: { en: 'Government maternity hospital', ta: 'அரசு மகப்பேறு மருத்துவமனை' },
  E: { en: "Government children's hospital", ta: 'அரசு குழந்தைகள் மருத்துவமனை' },
  F: { en: 'Government specialty hospital', ta: 'அரசு சிறப்பு மருத்துவமனை' },
  G: { en: 'Urban Community Health Centre (24x7)', ta: 'நகர்ப்புற சமுதாய சுகாதார நிலையம்' },
  H: { en: 'Urban Primary Health Centre', ta: 'நகர்ப்புற ஆரம்ப சுகாதார நிலையம்' },
};
// Maternity, children's and specialty hospitals (eye, mental health, thoracic, rehabilitation)
// are returned only when asked for, never for a general "nearest hospital" question.
const CATEGORY_FILTERS: Record<string, (code: string) => boolean> = {
  any: (code) => HOSPITAL_CATEGORIES.has(code) || PRIMARY_CATEGORIES.has(code),
  hospital: (code) => HOSPITAL_CATEGORIES.has(code),
  primary_health_centre: (code) => PRIMARY_CATEGORIES.has(code),
  maternity: (code) => code === 'D',
  children: (code) => code === 'E',
  specialty: (code) => code === 'F',
};
/** Order of preference when several services share one site. */
const SITE_PREFERENCE = ['B', 'A', 'C', 'D', 'E', 'F', 'G', 'H'];

export function insideChennai(lat: number, lng: number): boolean {
  const b = CHENNAI_BOUNDS;
  return lat >= b.south && lat <= b.north && lng >= b.west && lng <= b.east;
}

export function distanceKm(aLat: number, aLng: number, bLat: number, bLng: number): number {
  const radians = (degrees: number) => (degrees * Math.PI) / 180;
  const dLat = radians(bLat - aLat);
  const dLng = radians(bLng - aLng);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(radians(aLat)) * Math.cos(radians(bLat)) * Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(h));
}

/** Keeps only what a place query needs; rejects text that looks like a phone number. */
export function cleanPlaceText(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const text = value
    .replace(/[^\p{L}\p{M}\p{N}\s,.'#&()/-]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 120);
  if (!text || /\d{7,}/.test(text.replace(/\s/g, ''))) return null;
  return text;
}

const normalise = (text: string) =>
  text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\b(uphc|uchc|hp|road|rd|street|st|nagar|chennai)\b/g, (word) =>
      word === 'nagar' ? 'nagar' : '',
    )
    .replace(/\s+/g, ' ')
    .trim();

export function directionsUrl(facility: DirectoryFacility): string {
  // An approximate facility position would send the caller to the neighbourhood centre, so the
  // name and address are given instead and Google Maps finds the place itself.
  const destination =
    facility.coordinate_accuracy === 'official'
      ? `${facility.lat},${facility.lng}`
      : [facility.official_name, facility.address, 'Chennai'].filter(Boolean).join(', ');
  return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(destination)}`;
}

export class StaticFacilityDirectory implements FacilityDirectory {
  constructor(private readonly facilities: DirectoryFacility[]) {}
  recommendable() {
    return Promise.resolve(this.facilities);
  }
  /** Reads research/chennai-facilities/data/chennai_gov_facilities.json content. */
  static fromDataset(json: string): StaticFacilityDirectory {
    const parsed = JSON.parse(json) as {
      facilities: Array<
        Omit<DirectoryFacility, 'id'> & { facility_id: string; recommendable?: boolean }
      >;
    };
    return new StaticFacilityDirectory(
      parsed.facilities
        .filter((item) => item.recommendable === true)
        .map(({ facility_id, ...rest }) => ({ ...rest, id: facility_id })),
    );
  }
}

export interface RestReader {
  select<T extends Record<string, unknown>>(
    table: string,
    query: Record<string, string>,
  ): Promise<T[]>;
}

export class SupabaseFacilityDirectory implements FacilityDirectory {
  private cached: { at: number; rows: DirectoryFacility[] } | undefined;
  constructor(
    private readonly rest: RestReader,
    private readonly ttlMs = 10 * 60_000,
  ) {}
  async recommendable(): Promise<DirectoryFacility[]> {
    if (this.cached && Date.now() - this.cached.at < this.ttlMs) return this.cached.rows;
    const rows = await this.rest.select<DirectoryFacility & Record<string, unknown>>(
      'gov_facilities_recommendable',
      {
        select:
          'id,official_name,common_name,category,address,locality,zone,pincode,lat,lng,coordinate_accuracy,phone,emergency_24x7,site_id,in_gcc',
      },
    );
    this.cached = { at: Date.now(), rows };
    return rows;
  }
}

/** Counts external API use so cost and quota can be monitored. */
export class UsageMeter {
  readonly counts: Record<string, number> = {};
  add(api: string) {
    this.counts[api] = (this.counts[api] ?? 0) + 1;
  }
}

/** "Zone 8 Anna Nagar" (an administrative zone) is spoken as "Anna Nagar". */
const spokenLabel = (label: string) => label.replace(/^Zone \d+\s+/i, '');

function placeFromCandidates(
  candidates: Array<{ lat: number; lng: number; label: string; precision: Place['precision'] }>,
  source: Place['source'],
  near?: { lat: number; lng: number },
): GeocodeResult {
  const inside = candidates
    .filter((c) => insideChennai(c.lat, c.lng))
    .map((c) => ({ ...c, label: spokenLabel(c.label) }));
  if (!inside.length) return { status: 'not_found' };
  // Namesakes (OpenStreetMap has "Zone 8 Anna Nagar" and a small "Anna Nagar" in Tiruvottiyur):
  // the one near the directory's facilities of that locality wins.
  if (near && inside.length > 1) {
    const byDistance = [...inside].sort(
      (a, b) =>
        distanceKm(a.lat, a.lng, near.lat, near.lng) - distanceKm(b.lat, b.lng, near.lat, near.lng),
    );
    if (distanceKm(byDistance[0].lat, byDistance[0].lng, near.lat, near.lng) < 5)
      return { status: 'ok', place: { ...byDistance[0], source } };
  }
  // Otherwise two places with the same name more than 3 km apart: ask the caller. Different
  // names ("Anna Nagar" and "Anna Nagar West") are not ambiguous.
  const firstName = (label: string) => label.split(',')[0].trim().toLowerCase();
  const sameName = inside.filter((c) => firstName(c.label) === firstName(inside[0].label));
  const distinct = sameName.filter(
    (c, index) =>
      sameName.findIndex((other) => distanceKm(c.lat, c.lng, other.lat, other.lng) < 3) === index,
  );
  if (distinct.length > 1 && distinct[0].precision === 'locality')
    return { status: 'ambiguous', options: distinct.slice(0, 3).map((c) => c.label) };
  const best = inside[0];
  return { status: 'ok', place: { ...best, source } };
}

export class GoogleGeocoder implements Geocoder {
  readonly name = 'google';
  constructor(
    private readonly apiKey: string,
    private readonly usage: UsageMeter,
    private readonly fetcher: Fetch = fetch,
  ) {}
  async geocode(text: string, near?: { lat: number; lng: number }): Promise<GeocodeResult> {
    const b = CHENNAI_BOUNDS;
    const params = new URLSearchParams({
      address: text.toLowerCase().includes('chennai') ? text : `${text}, Chennai`,
      components: 'country:IN',
      bounds: `${b.south},${b.west}|${b.north},${b.east}`,
      region: 'in',
      key: this.apiKey,
    });
    this.usage.add('google_geocoding');
    try {
      const response = await this.fetcher(
        `https://maps.googleapis.com/maps/api/geocode/json?${params}`,
        { signal: AbortSignal.timeout(5_000) },
      );
      const body = (await response.json()) as {
        status: string;
        results?: Array<{
          formatted_address: string;
          types: string[];
          geometry: { location: { lat: number; lng: number }; location_type: string };
        }>;
      };
      if (body.status === 'ZERO_RESULTS') return { status: 'not_found' };
      if (body.status !== 'OK') return { status: 'unavailable', reason: `google_${body.status}` };
      return placeFromCandidates(
        (body.results ?? []).map((r) => ({
          lat: r.geometry.location.lat,
          lng: r.geometry.location.lng,
          label: r.formatted_address,
          precision:
            r.geometry.location_type === 'ROOFTOP' ||
            r.geometry.location_type === 'RANGE_INTERPOLATED'
              ? 'address'
              : r.types.some((t) =>
                    ['point_of_interest', 'establishment', 'transit_station'].includes(t),
                  )
                ? 'landmark'
                : 'locality',
        })),
        'google',
        near,
      );
    } catch {
      return { status: 'unavailable', reason: 'google_request_failed' };
    }
  }
}

export class NominatimGeocoder implements Geocoder {
  readonly name = 'openstreetmap';
  private queue: Promise<unknown> = Promise.resolve();
  constructor(
    private readonly usage: UsageMeter,
    private readonly fetcher: Fetch = fetch,
    /** Nominatim policy: at most one request per second. */
    private readonly minIntervalMs = 1_100,
  ) {}
  geocode(text: string, near?: { lat: number; lng: number }): Promise<GeocodeResult> {
    const run = this.queue.then(() => this.request(text, near));
    this.queue = run.then(
      () => new Promise((resolve) => setTimeout(resolve, this.minIntervalMs)),
      () => undefined,
    );
    return run;
  }
  private async request(text: string, near?: { lat: number; lng: number }): Promise<GeocodeResult> {
    const b = CHENNAI_BOUNDS;
    const params = new URLSearchParams({
      q: text.toLowerCase().includes('chennai') ? text : `${text}, Chennai`,
      format: 'jsonv2',
      countrycodes: 'in',
      limit: '5',
      viewbox: `${b.west},${b.north},${b.east},${b.south}`,
      bounded: '1',
    });
    this.usage.add('openstreetmap_nominatim');
    try {
      const response = await this.fetcher(`https://nominatim.openstreetmap.org/search?${params}`, {
        headers: { 'User-Agent': 'NALAM-health-awareness/1.0' },
        signal: AbortSignal.timeout(6_000),
      });
      if (!response.ok) return { status: 'unavailable', reason: `nominatim_${response.status}` };
      const rows = (await response.json()) as Array<{
        lat: string;
        lon: string;
        display_name: string;
        addresstype?: string;
        category?: string;
      }>;
      if (!rows.length) return { status: 'not_found' };
      return placeFromCandidates(
        rows.map((row) => ({
          lat: Number(row.lat),
          lng: Number(row.lon),
          label: row.display_name.split(',').slice(0, 3).join(',').trim(),
          precision: ['road', 'house', 'building'].includes(row.addresstype ?? '')
            ? 'address'
            : ['amenity', 'tourism', 'railway', 'highway', 'shop', 'building'].includes(
                  row.category ?? '',
                ) &&
                !['suburb', 'neighbourhood', 'quarter', 'city_district'].includes(
                  row.addresstype ?? '',
                )
              ? 'landmark'
              : 'locality',
        })),
        'openstreetmap',
        near,
      );
    } catch {
      return { status: 'unavailable', reason: 'nominatim_request_failed' };
    }
  }
}

/** Uses the directory's own locality names when no external geocoder can answer. */
export class DirectoryLocalityGeocoder implements Geocoder {
  readonly name = 'directory';
  constructor(private readonly directory: FacilityDirectory) {}
  async geocode(text: string): Promise<GeocodeResult> {
    const wanted = normalise(text);
    if (!wanted) return { status: 'not_found' };
    const matches = (await this.directory.recommendable()).filter((facility) => {
      const locality = normalise(facility.locality ?? '');
      return (
        locality && (locality === wanted || locality.includes(wanted) || wanted.includes(locality))
      );
    });
    if (!matches.length) return { status: 'not_found' };
    const lat = matches.reduce((sum, f) => sum + f.lat, 0) / matches.length;
    const lng = matches.reduce((sum, f) => sum + f.lng, 0) / matches.length;
    return {
      status: 'ok',
      place: {
        lat,
        lng,
        label: matches[0].locality ?? text,
        precision: 'locality',
        source: 'directory',
      },
    };
  }
}

/** Tries each geocoder in turn while the previous one is unavailable or finds nothing. */
export class GeocoderChain implements Geocoder {
  readonly name = 'chain';
  private readonly cache = new Map<string, { at: number; result: GeocodeResult }>();
  constructor(
    private readonly geocoders: Geocoder[],
    private readonly ttlMs = 24 * 60 * 60_000,
    private readonly maxEntries = 500,
  ) {}
  async geocode(text: string): Promise<GeocodeResult> {
    const key = text.toLowerCase();
    const hit = this.cache.get(key);
    if (hit && Date.now() - hit.at < this.ttlMs) return hit.result;
    // Where the directory has facilities of this locality, to choose between namesakes.
    const local = this.geocoders.find((g) => g instanceof DirectoryLocalityGeocoder);
    const hint = local ? await local.geocode(text) : undefined;
    const near = hint?.status === 'ok' ? { lat: hint.place.lat, lng: hint.place.lng } : undefined;
    let last: GeocodeResult = { status: 'not_found' };
    for (const geocoder of this.geocoders) {
      last = await geocoder.geocode(text, near);
      if (last.status === 'ok' || last.status === 'ambiguous') break;
    }
    // The directory fallback is a rough stand-in while map services fail; never cache it, so
    // the next search tries the real geocoder again.
    const roughFallback = last.status === 'ok' && last.place.source === 'directory';
    if (last.status !== 'unavailable' && !roughFallback) {
      if (this.cache.size >= this.maxEntries)
        this.cache.delete(this.cache.keys().next().value as string);
      this.cache.set(key, { at: Date.now(), result: last });
    }
    return last;
  }
}

export class GoogleRoutes implements RouteService {
  constructor(
    private readonly apiKey: string,
    private readonly usage: UsageMeter,
    private readonly fetcher: Fetch = fetch,
  ) {}
  async travel(origin: Place, destinations: DirectoryFacility[]) {
    this.usage.add('google_routes_matrix');
    const point = (lat: number, lng: number) => ({
      waypoint: { location: { latLng: { latitude: lat, longitude: lng } } },
    });
    try {
      const response = await this.fetcher(
        'https://routes.googleapis.com/distanceMatrix/v2:computeRouteMatrix',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Goog-Api-Key': this.apiKey,
            'X-Goog-FieldMask': 'originIndex,destinationIndex,distanceMeters,duration,condition',
          },
          body: JSON.stringify({
            origins: [point(origin.lat, origin.lng)],
            destinations: destinations.map((d) => point(d.lat, d.lng)),
            travelMode: 'DRIVE',
            routingPreference: 'TRAFFIC_UNAWARE',
          }),
          signal: AbortSignal.timeout(6_000),
        },
      );
      if (!response.ok) return destinations.map(() => null);
      const rows = (await response.json()) as Array<{
        destinationIndex: number;
        distanceMeters?: number;
        duration?: string;
        condition?: string;
      }>;
      const out: Array<TravelEstimate | null> = destinations.map(() => null);
      for (const row of rows) {
        if (row.condition !== 'ROUTE_EXISTS' || row.distanceMeters === undefined || !row.duration)
          continue;
        out[row.destinationIndex] = {
          distance_km: Math.round(row.distanceMeters / 100) / 10,
          duration_min: Math.round(Number.parseInt(row.duration, 10) / 60),
        };
      }
      return out;
    } catch {
      return destinations.map(() => null);
    }
  }
}

export interface FinderArgs {
  locality?: unknown;
  address?: unknown;
  landmark?: unknown;
  use_gps?: unknown;
  category?: unknown;
  radius_km?: unknown;
  max_results?: unknown;
  include_travel_time?: unknown;
}

export interface FinderResultItem {
  name: string;
  official_name: string;
  type: string | undefined;
  type_ta: string | undefined;
  address: string;
  /** Null when the caller's position is only a rough directory estimate. */
  distance_km: number | null;
  /** Say exactly this (Tamil or English); never restate the number another way. */
  distance_spoken: { ta: string; en: string };
  /** Where it is, as it can be said aloud: street and area, without PIN or "Chennai". */
  where: string;
  distance_basis: 'straight line';
  location_approximate: boolean;
  road_distance_km: number | null;
  drive_minutes: number | null;
  phone: string | null;
  open_24x7: string;
  also_at_this_site: string[];
  directions_url: string;
}

export type FinderResult =
  | {
      status: 'ok';
      origin: { label: string; precision: Place['precision']; source: Place['source'] };
      searched: { category: string; radius_km: number };
      counts_within_radius: { hospitals: number; health_centres: number };
      /** Say this first: the nearest facility, where it is and how far (Tamil and English). */
      nearest_summary: { ta: string; en: string };
      results: FinderResultItem[];
      notes: string[];
    }
  | {
      status: 'no_match';
      origin: { label: string; precision: Place['precision'] };
      message: string;
    }
  | { status: 'ambiguous'; options: string[]; message: string }
  | {
      status: 'need_location' | 'unavailable' | 'place_not_found' | 'outside_area';
      message: string;
    };

/** Farther than this from every listed facility means the place is outside the list's area. */
const COVERAGE_KM = 4;
/** Neighbouring corporations and districts named in a place label: not covered by the list. */
const OTHER_CORPORATIONS =
  /\b(Avadi|Tambaram|Pallavaram|Poonamallee|Tiruvallur|Thiruvallur District|Kanchipuram|Chengalpattu)\b/i;

export interface FinderDependencies {
  directory: FacilityDirectory;
  geocoder: Geocoder;
  routes?: RouteService;
}

const PRECISION_NOTE: Record<Place['precision'], string | null> = {
  gps: null,
  address: null,
  landmark: 'Based on the landmark the caller named.',
  locality:
    "Based on the centre of the neighbourhood, not the caller's exact home. Say this, and offer to use a nearby landmark (or GPS, with permission) for a more accurate result.",
};

const TAMIL_KM: Record<number, string> = {
  0.5: 'அரை',
  1: 'ஒரு',
  1.5: 'ஒன்றரை',
  2: 'ரெண்டு',
  2.5: 'ரெண்டரை',
  3: 'மூணு',
  3.5: 'மூணரை',
  4: 'நாலு',
  4.5: 'நாலரை',
  5: 'அஞ்சு',
  6: 'ஆறு',
  7: 'ஏழு',
  8: 'எட்டு',
  9: 'ஒன்பது',
  10: 'பத்து',
  11: 'பதினொன்னு',
  12: 'பன்னெண்டு',
  13: 'பதிமூணு',
  14: 'பதினாலு',
  15: 'பதினஞ்சு',
};

/**
 * The distance as it should be spoken, so the model never has to round or translate a number
 * (live test: it once said "one kilometre" for 1.9 km). Half-km steps up to 5 km, then whole km.
 */
export function spokenDistance(km: number): { ta: string; en: string } {
  const rounded = km < 5 ? Math.max(0.5, Math.round(km * 2) / 2) : Math.min(15, Math.round(km));
  return {
    ta: `சுமார் ${TAMIL_KM[rounded]} கிலோமீட்டர்`,
    en: `about ${rounded} km`,
  };
}

/** Address for speech: drops PIN codes, "Chennai", "Tamil Nadu" and "Ch-NN" endings. */
export function spokenAddress(facility: Pick<DirectoryFacility, 'address' | 'locality'>): string {
  const cleaned = (facility.address ?? '')
    .replace(/\b(Tamil Nadu|India)\b/gi, '')
    .replace(/\bCh(ennai)?\s*[-\u2013]?\s*(600\s?)?\d{1,3}\b\.?/gi, '')
    .replace(/\b600\s?\d{3}\b/g, '')
    .replace(/\bChennai\b/gi, '')
    .replace(/\s*,\s*(,\s*)+/g, ', ')
    .replace(/\s+/g, ' ')
    .replace(/^[\s,.-]+|[\s,.-]+$/g, '');
  return cleaned || facility.locality || 'address not listed';
}

const clampNumber = (value: unknown, fallback: number, min: number, max: number) => {
  const number = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(number) ? Math.min(Math.max(number, min), max) : fallback;
};

export async function findNearbyGovernmentHospitals(
  dependencies: FinderDependencies,
  args: FinderArgs,
  gps?: { lat: number; lng: number },
): Promise<FinderResult> {
  const category =
    typeof args.category === 'string' && args.category in CATEGORY_FILTERS ? args.category : 'any';
  const radiusKm = clampNumber(args.radius_km, 5, 1, 25);
  const maxResults = Math.round(clampNumber(args.max_results, 3, 1, 5));

  let origin: Place;
  if (gps) {
    if (!insideChennai(gps.lat, gps.lng))
      return {
        status: 'outside_area',
        message: 'The shared location is outside the Chennai area this directory covers.',
      };
    origin = { ...gps, label: 'caller GPS location', precision: 'gps', source: 'gps' };
  } else {
    const text =
      cleanPlaceText(args.address) ??
      cleanPlaceText(args.landmark) ??
      cleanPlaceText(args.locality);
    if (!text)
      return {
        status: 'need_location',
        message: 'Ask which area of Chennai they are in, or a nearby landmark.',
      };
    const found = await dependencies.geocoder.geocode(text);
    if (found.status === 'ambiguous')
      return {
        status: 'ambiguous',
        options: found.options,
        message: 'Ask the caller which of these they mean.',
      };
    if (found.status === 'unavailable')
      return {
        status: 'unavailable',
        message:
          'Location lookup is not available right now. Suggest the nearest government hospital they already know, or calling 104.',
      };
    if (found.status === 'not_found')
      return {
        status: 'place_not_found',
        message:
          'That place was not found in Chennai. Ask for the area name again or a nearby landmark.',
      };
    origin = found.place;
  }

  // The list covers Greater Chennai Corporation only. Inside it a listed facility is always within
  // about 3.5 km (140 UPHCs); a place farther than COVERAGE_KM from all of them, or named as a
  // neighbouring corporation, is outside. There, naming the nearest listed one would send a
  // family past their own government hospital (Avadi → Anna Nagar GH, 12 km, test call 2026-12-10).
  const everything = await dependencies.directory.recommendable();
  const closestAny = Math.min(
    ...everything.map((facility) => distanceKm(origin.lat, origin.lng, facility.lat, facility.lng)),
  );
  if (closestAny > COVERAGE_KM || OTHER_CORPORATIONS.test(origin.label))
    return {
      status: 'outside_area',
      message: `${origin.label} is outside Greater Chennai Corporation, the only area this list covers, so do not name any facility from it. Say plainly that this place is not in your list, and tell them to go to the nearest government hospital in their own area (people nearby will know it). For a danger sign, also: call one-zero-eight now. Otherwise one-zero-four can tell them where to go.`,
    };

  const allowed = CATEGORY_FILTERS[category];
  const ranked = everything
    .filter((facility) => allowed(facility.category))
    .map((facility) => ({
      facility,
      km: distanceKm(origin.lat, origin.lng, facility.lat, facility.lng),
    }))
    .sort((a, b) => a.km - b.km);
  // One result per physical site: a UCHC and a UPHC at one address are one place to go.
  const sites = new Map<string, { facility: DirectoryFacility; km: number; also: string[] }>();
  for (const item of ranked) {
    const key = item.facility.site_id ?? item.facility.id;
    const existing = sites.get(key);
    if (!existing) {
      sites.set(key, { ...item, also: [] });
      continue;
    }
    const better =
      SITE_PREFERENCE.indexOf(item.facility.category) <
      SITE_PREFERENCE.indexOf(existing.facility.category);
    const label = CATEGORY_LABELS[(better ? existing : item).facility.category]?.en;
    if (better) sites.set(key, { ...item, also: [...existing.also, label] });
    else existing.also.push(label);
  }
  const unique = [...sites.values()];
  const inRadius = unique.filter((item) => item.km <= radiusKm);
  const chosen = (inRadius.length ? inRadius : unique.filter((item) => item.km <= 15)).slice(
    0,
    maxResults,
  );
  if (!chosen.length)
    return {
      status: 'no_match',
      origin: { label: origin.label, precision: origin.precision },
      message:
        'No verified government facility of this kind was found nearby. Suggest calling 104 for guidance, or 108 in an emergency.',
    };

  const travel =
    args.include_travel_time === true && dependencies.routes
      ? await dependencies.routes.travel(
          origin,
          chosen.map((c) => c.facility),
        )
      : undefined;
  const notes = [
    PRECISION_NOTE[origin.precision],
    inRadius.length
      ? null
      : `None within ${radiusKm} km; these are the nearest found. Still name the nearest one and where it is.`,
    chosen.some((c) => c.facility.coordinate_accuracy !== 'official')
      ? 'Distances to facilities marked location_approximate are approximate (their position is known only to the neighbourhood).'
      : null,
    args.include_travel_time === true && !travel
      ? 'Travel time is not available; give straight-line distance only.'
      : null,
    'Only facilities from the verified government directory are listed; it may not include every facility.',
  ].filter((note): note is string => Boolean(note));

  const nearest = chosen[0];
  const nearestName = nearest.facility.common_name ?? nearest.facility.official_name;
  const nearestWhere = spokenAddress(nearest.facility);
  const nearestDistance = spokenDistance(nearest.km);
  // Without a real geocoded position (map services failing), the directory's own locality names
  // only say which facilities are around there; any distance would be made up.
  const distanceKnown = origin.source !== 'directory';
  const nearest_summary = distanceKnown
    ? {
        ta: `பக்கத்துல இருக்கது ${nearestName}, ${nearestWhere}-ல இருக்கு, ${nearestDistance.ta} தூரத்துல.`,
        en: `The nearest is ${nearestName}, at ${nearestWhere}, ${nearestDistance.en} away.`,
      }
    : {
        ta: `பக்கத்துல இருக்கது ${nearestName}, ${nearestWhere}-ல இருக்கு.`,
        en: `A government facility there is ${nearestName}, at ${nearestWhere}.`,
      };
  return {
    status: 'ok',
    origin: { label: origin.label, precision: origin.precision, source: origin.source },
    searched: { category, radius_km: radiusKm },
    nearest_summary,
    counts_within_radius: {
      hospitals: inRadius.filter((c) => HOSPITAL_CATEGORIES.has(c.facility.category)).length,
      health_centres: inRadius.filter((c) => PRIMARY_CATEGORIES.has(c.facility.category)).length,
    },
    results: chosen.map(({ facility, km, also }, index) => ({
      name: facility.common_name ?? facility.official_name,
      official_name: facility.official_name,
      type: CATEGORY_LABELS[facility.category]?.en,
      type_ta: CATEGORY_LABELS[facility.category]?.ta,
      address: facility.address ?? 'address not listed',
      distance_km: distanceKnown ? Math.round(km * 10) / 10 : null,
      distance_spoken: distanceKnown
        ? spokenDistance(km)
        : { ta: 'தூரம் இப்போ சரியா தெரியல', en: 'the distance is not available right now' },
      where: spokenAddress(facility),
      distance_basis: 'straight line' as const,
      location_approximate: facility.coordinate_accuracy !== 'official',
      road_distance_km: travel?.[index]?.distance_km ?? null,
      drive_minutes: travel?.[index]?.duration_min ?? null,
      phone: facility.phone ?? null,
      open_24x7: facility.emergency_24x7.startsWith('yes')
        ? 'yes'
        : 'not stated in official sources',
      also_at_this_site: also,
      directions_url: directionsUrl(facility),
    })),
    notes,
  };
}
