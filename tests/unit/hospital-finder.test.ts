import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  classifyPlaces,
  nameSimilarity,
} from '../../supabase/functions/_shared/facility-candidates';
import {
  cleanPlaceText,
  distanceKm,
  findNearbyGovernmentHospitals,
  StaticFacilityDirectory,
} from '../../supabase/functions/_shared/hospital-finder';
import { createHospitalFinder } from '../../supabase/functions/_shared/hospital-finder-setup';

const DATASET = readFileSync(
  'research/chennai-facilities/data/chennai_gov_facilities.json',
  'utf8',
);
const ALL = (JSON.parse(DATASET) as { facilities: Array<Record<string, unknown>> }).facilities;
const directory = StaticFacilityDirectory.fromDataset(DATASET);
const byId = (id: string) => ALL.find((f) => f.facility_id === id)!;

type Reply = { status?: number; body: unknown } | 'fail';

/** Fake map services keyed by a substring of the request URL. */
function fakeFetch(routes: Record<string, Reply>) {
  const calls: string[] = [];
  const fetcher = (async (input: string | URL) => {
    const url = String(input);
    calls.push(url);
    const key = Object.keys(routes).find((k) =>
      decodeURIComponent(url.replace(/\+/g, ' ')).includes(k),
    );
    const reply = key ? routes[key] : { body: [] };
    if (reply === 'fail') throw new Error('network down');
    return new Response(JSON.stringify(reply.body), { status: reply.status ?? 200 });
  }) as typeof fetch;
  return { fetcher, calls };
}

const osm = (
  name: string,
  lat: number,
  lng: number,
  addresstype = 'suburb',
  category = 'place',
) => ({
  lat: String(lat),
  lon: String(lng),
  display_name: `${name}, Chennai, Tamil Nadu, India`,
  addresstype,
  category,
});

// OpenStreetMap really returns these two for "Anna Nagar, Chennai" (checked 2026-11-29).
const ANNA_NAGAR = [
  osm('Zone 8 Anna Nagar', 13.0882, 80.2073, 'suburb', 'boundary'),
  osm('Anna Nagar, Ward 2, Zone 1 Tiruvottiyur', 13.2073, 80.315, 'locality'),
];

function finder(routes: Record<string, Reply>, googleMapsKey?: string) {
  const fake = fakeFetch(routes);
  return {
    ...createHospitalFinder({ directory, googleMapsKey, fetcher: fake.fetcher }),
    calls: fake.calls,
  };
}

describe('find_nearby_government_hospitals', () => {
  it('1. Anna Nagar: picks the neighbourhood over its namesake and returns the peripheral hospital first', async () => {
    const f = finder({ 'q=Anna Nagar': { body: ANNA_NAGAR } });
    const result = await findNearbyGovernmentHospitals(f, {
      locality: 'Anna Nagar',
      category: 'hospital',
    });
    expect(result.status).toBe('ok');
    if (result.status !== 'ok' || !('results' in result)) throw new Error('no results');
    expect(result.origin).toMatchObject({ precision: 'locality' });
    expect(result.origin.label).toMatch(/^Anna Nagar, Chennai/);
    expect(result.origin.label).not.toContain('Tiruvottiyur');
    expect(result.results[0]).toMatchObject({
      name: 'Anna Nagar GH',
      type: 'Government peripheral hospital',
      location_approximate: false,
    });
    // Checked against the official coordinates: Zone 8 centre to the hospital is 1.5 km.
    const gh = byId('TN-gph-annanagar');
    expect(result.results[0].distance_km).toBeCloseTo(
      distanceKm(13.0882, 80.2073, gh.lat as number, gh.lng as number),
      1,
    );
    expect(result.results[0].distance_km).toBe(1.5);
    expect(result.notes.join(' ')).toContain('centre of the neighbourhood');
  });

  it('2. Arumbakkam: nearest centres of any kind, one result per physical site', async () => {
    const f = finder({
      'q=Arumbakkam': { body: [osm('Arumbakkam, Zone 8 Anna Nagar', 13.0731, 80.2104)] },
    });
    const result = await findNearbyGovernmentHospitals(f, { locality: 'Arumbakkam' });
    if (result.status !== 'ok' || !('results' in result)) throw new Error('no results');
    expect(result.results).toHaveLength(3);
    const distances = result.results.map((r) => r.distance_km ?? Number.NaN);
    expect(distances).toEqual([...distances].sort((a, b) => a - b));
    expect(new Set(result.results.map((r) => r.official_name)).size).toBe(3);
  });

  it('3. a specific address is placed at street precision with no neighbourhood caveat', async () => {
    const f = finder({
      'Jawaharlal Nehru Road': {
        body: [osm('Jawaharlal Nehru Road', 13.0746, 80.2149, 'road', 'highway')],
      },
    });
    const result = await findNearbyGovernmentHospitals(f, {
      address: 'Jawaharlal Nehru Road, Arumbakkam',
    });
    if (result.status !== 'ok' || !('results' in result)) throw new Error('no results');
    expect(result.origin.precision).toBe('address');
    expect(result.notes.join(' ')).not.toContain('centre of the neighbourhood');
  });

  it('4. a landmark is placed as a landmark', async () => {
    const f = finder({
      'Koyambedu bus terminus': {
        body: [osm('Chennai Mofussil Bus Terminus', 13.0694, 80.1948, 'amenity', 'amenity')],
      },
    });
    const result = await findNearbyGovernmentHospitals(f, {
      landmark: 'Koyambedu bus terminus',
      category: 'hospital',
    });
    if (result.status !== 'ok' || !('results' in result)) throw new Error('no results');
    expect(result.origin.precision).toBe('landmark');
    expect(
      result.results.every((r) =>
        [
          'Government peripheral hospital',
          'Government medical college hospital',
          'Government hospital',
        ].includes(String(r.type)),
      ),
    ).toBe(true);
  });

  it('5. GPS: a shared position needs no geocoder and is never sent anywhere', async () => {
    const f = finder({});
    const result = await findNearbyGovernmentHospitals(
      f,
      { use_gps: true, category: 'hospital' },
      { lat: 13.0955, lng: 80.2193 },
    );
    if (result.status !== 'ok' || !('results' in result)) throw new Error('no results');
    expect(result.origin.precision).toBe('gps');
    expect(result.results[0].name).toBe('Anna Nagar GH');
    expect(f.calls).toEqual([]);
    const outside = await findNearbyGovernmentHospitals(f, {}, { lat: 12.9, lng: 77.6 });
    expect(outside.status).toBe('outside_area');
  });

  it('6. how many nearby: counts general hospitals and health centres separately within the radius', async () => {
    const f = finder({ 'q=Anna Nagar': { body: ANNA_NAGAR } });
    const result = await findNearbyGovernmentHospitals(f, {
      locality: 'Anna Nagar',
      category: 'any',
      radius_km: 3,
    });
    if (result.status !== 'ok' || !('counts_within_radius' in result))
      throw new Error('no results');
    expect(result.counts_within_radius.hospitals).toBeGreaterThanOrEqual(1);
    expect(result.counts_within_radius.health_centres).toBeGreaterThan(0);
    expect(result.searched.radius_km).toBe(3);
  });

  it('7. closest: never offers specialty or restricted hospitals for a general request', async () => {
    const f = finder({ 'q=Kilpauk': { body: [osm('Kilpauk', 13.0832, 80.238)] } });
    const result = await findNearbyGovernmentHospitals(f, {
      locality: 'Kilpauk',
      category: 'hospital',
      max_results: 5,
    });
    if (result.status !== 'ok' || !('results' in result)) throw new Error('no results');
    const names = result.results.map((r) => r.official_name).join(' | ');
    expect(names).not.toMatch(/Mental|Rehabilitation|Thoracic|ESI|Railway|Dispensary/);
  });

  it('8. directions: a Maps link always; road time only when Routes is available', async () => {
    const f = finder(
      {
        'geocode/json': {
          body: {
            status: 'OK',
            results: [
              {
                formatted_address: 'Anna Nagar, Chennai',
                types: ['sublocality'],
                geometry: {
                  location: { lat: 13.0882, lng: 80.2073 },
                  location_type: 'APPROXIMATE',
                },
              },
            ],
          },
        },
        computeRouteMatrix: {
          body: [
            {
              originIndex: 0,
              destinationIndex: 0,
              distanceMeters: 2300,
              duration: '540s',
              condition: 'ROUTE_EXISTS',
            },
          ],
        },
      },
      'test-key',
    );
    const result = await findNearbyGovernmentHospitals(f, {
      locality: 'Anna Nagar',
      category: 'hospital',
      include_travel_time: true,
      max_results: 1,
    });
    if (result.status !== 'ok' || !('results' in result)) throw new Error('no results');
    expect(result.results[0].directions_url).toBe(
      'https://www.google.com/maps/dir/?api=1&destination=13.09554669%2C80.219326',
    );
    expect(result.results[0]).toMatchObject({ road_distance_km: 2.3, drive_minutes: 9 });
    expect(f.usage.counts).toEqual({ google_geocoding: 1, google_routes_matrix: 1 });
    // Nothing but the place text goes to Google.
    expect(f.calls[0]).toContain('address=Anna+Nagar%2C+Chennai');
  });

  it('8b. an approximate facility position gets a name-and-address directions link', async () => {
    const f = finder({ 'q=Saidapet': { body: [osm('Saidapet', 13.0213, 80.2231)] } });
    const result = await findNearbyGovernmentHospitals(f, {
      locality: 'Saidapet',
      category: 'primary_health_centre',
      max_results: 1,
    });
    if (result.status !== 'ok' || !('results' in result)) throw new Error('no results');
    expect(result.results[0].location_approximate).toBe(true);
    expect(decodeURIComponent(result.results[0].directions_url)).toContain(
      result.results[0].official_name,
    );
  });

  it('9. no matching government facility nearby', async () => {
    // Inside the corporation, but over 15 km from the only children's hospital (Egmore).
    const f = finder({ Sholinganallur: { body: [osm('Sholinganallur', 12.901, 80.2279)] } });
    const result = await findNearbyGovernmentHospitals(f, {
      locality: 'Sholinganallur',
      category: 'children',
    });
    expect(result.status).toBe('no_match');
    expect(JSON.stringify(result)).toContain('104');
  });

  it('10. Google and OpenStreetMap down: falls back to the directory, then says it is unavailable', async () => {
    const f = finder({ 'geocode/json': 'fail', nominatim: 'fail' }, 'test-key');
    const viaDirectory = await findNearbyGovernmentHospitals(f, { locality: 'Ayanavaram' });
    expect(viaDirectory.status).toBe('ok');
    if (viaDirectory.status === 'ok' && 'origin' in viaDirectory)
      expect(viaDirectory.origin.source).toBe('directory');
    const unknown = await findNearbyGovernmentHospitals(f, { locality: 'Nowhere Nagar Extension' });
    expect(unknown.status).toBe('place_not_found');
    const empty = createHospitalFinder({
      directory: new StaticFacilityDirectory([]),
      fetcher: fakeFetch({ nominatim: 'fail' }).fetcher,
    });
    expect((await findNearbyGovernmentHospitals(empty, { locality: 'Ayanavaram' })).status).toBe(
      'place_not_found',
    );
  });

  it('asks the caller to choose when two places share a name and the directory cannot decide', async () => {
    const f = finder({
      'q=Gandhi Nagar': {
        body: [osm('Gandhi Nagar', 13.006, 80.256), osm('Gandhi Nagar', 13.12, 80.29)],
      },
    });
    const result = await findNearbyGovernmentHospitals(f, { locality: 'Gandhi Nagar' });
    expect(result.status).toBe('ambiguous');
  });

  it('asks for a location when none was given and rejects phone-number-like text', async () => {
    const f = finder({});
    expect((await findNearbyGovernmentHospitals(f, {})).status).toBe('need_location');
    expect(cleanPlaceText('call 9876543210')).toBeNull();
    expect(cleanPlaceText('  Anna   Nagar <script> ')).toBe('Anna Nagar script');
  });

  it('caches geocodes and spaces OpenStreetMap requests', async () => {
    const f = finder({ 'q=Anna Nagar': { body: ANNA_NAGAR } });
    await findNearbyGovernmentHospitals(f, { locality: 'Anna Nagar' });
    await findNearbyGovernmentHospitals(f, { locality: 'anna nagar' });
    expect(f.calls.filter((url) => url.includes('nominatim'))).toHaveLength(1);
  });
});

describe('facility directory data', () => {
  const recommendable = ALL.filter((f) => f.recommendable);

  it('12. never recommends uncertain ownership, review items, restricted or unplaced facilities', () => {
    expect(byId('TN-kcssh')).toMatchObject({
      verification_status: 'ownership_secondary',
      recommendable: false,
    });
    expect(byId('TN-gph-saidapet')).toMatchObject({
      verification_status: 'needs_review',
      recommendable: false,
    });
    for (const f of recommendable) {
      expect(f.access).toBe('public');
      expect(f.lat).not.toBeNull();
      expect(f.location_suspect).toBe(false);
      expect(['verified_official', 'verified_official_multiple']).toContain(f.verification_status);
    }
    expect(recommendable.some((f) => ['I', 'X'].includes(String(f.category)))).toBe(false);
  });

  it('keeps every official coordinate and source, and invents no phone numbers', () => {
    for (const f of ALL) {
      expect((f.source_ids as string[]).length).toBeGreaterThan(0);
      if (f.phone) expect(f.phone_source).toBeTruthy();
      if (f.lat !== null) expect(f.coordinate_source).toBeTruthy();
    }
    expect(byId('TN-kmch')).toMatchObject({
      lat: 13.07837948,
      lng: 80.243809,
      coordinate_accuracy: 'official',
    });
    expect(new Set(ALL.map((f) => f.facility_id)).size).toBe(ALL.length);
  });

  it('11. duplicates in external search results are matched to the directory, not added', () => {
    const entries = ALL.map((f) => ({
      id: String(f.facility_id),
      official_name: String(f.official_name),
      common_name: f.common_name as string,
      aliases: f.aliases as string[],
      lat: f.lat as number | null,
      lng: f.lng as number | null,
    }));
    const { duplicates, candidates } = classifyPlaces(
      [
        {
          external_id: 'g:1',
          name: 'Government Peripheral Hospital Anna Nagar',
          address: null,
          lat: 13.0957,
          lng: 80.2195,
        },
        {
          external_id: 'g:1',
          name: 'Government Peripheral Hospital Anna Nagar',
          address: null,
          lat: 13.0957,
          lng: 80.2195,
        },
        {
          external_id: 'g:2',
          name: 'Govt. Kilpauk Medical College Hospital',
          address: null,
          lat: 13.0789,
          lng: 80.2441,
        },
        {
          external_id: 'g:3',
          name: 'Sunrise Multispeciality Clinic',
          address: null,
          lat: 13.05,
          lng: 80.15,
        },
      ],
      entries,
    );
    expect(duplicates.map((d) => d.facility_id)).toEqual(['TN-gph-annanagar', 'TN-kmch']);
    expect(candidates).toEqual([
      expect.objectContaining({ external_id: 'g:3', status: 'pending', ownership: 'unverified' }),
    ]);
    expect(nameSimilarity('Govt.KGH', 'Government Kasturba Gandhi Hospital')).toBeLessThan(0.6);
  });
});

describe('spoken distances', () => {
  it('words distances for speech so the agent never rounds them itself', async () => {
    const { spokenDistance } = await import('../../supabase/functions/_shared/hospital-finder');
    expect(spokenDistance(1.9)).toEqual({ ta: 'சுமார் ரெண்டு கிலோமீட்டர்', en: 'about 2 km' });
    expect(spokenDistance(1.5)).toEqual({ ta: 'சுமார் ஒன்றரை கிலோமீட்டர்', en: 'about 1.5 km' });
    expect(spokenDistance(0.1).en).toBe('about 0.5 km');
    expect(spokenDistance(7.4).ta).toBe('சுமார் ஏழு கிலோமீட்டர்');
    expect(spokenDistance(40).en).toBe('about 15 km');
  });
});

describe('caller outside the covered area', () => {
  it('Avadi: names no far-away facility; sends them to their own area government hospital or 108', async () => {
    // A test call (2026-12-10) sent an Avadi family with a breathing emergency to Anna Nagar GH,
    // 12 km away, past Avadi's own government hospital, which this list does not cover.
    const f = finder({
      'q=Avadi': { body: [osm('Avadi, Chennai Metropolitan Area', 13.1147, 80.0982)] },
      Estate: {
        body: [osm('Chennai - Thiruvallur High Road, JB Estate, Avadi', 13.1108, 80.1124)],
      },
    });
    for (const locality of ['Avadi', 'JB Estate, Avadi']) {
      const result = await findNearbyGovernmentHospitals(f, { locality, category: 'hospital' });
      expect(result.status).toBe('outside_area');
      const text = JSON.stringify(result);
      expect(text).not.toContain('Anna Nagar GH');
      expect(text).toContain('one-zero-eight');
    }
  });

  it('Arumbakkam, inside the covered area: names the nearest listed facility', async () => {
    const f = finder({ Arumbakkam: { body: [osm('Arumbakkam', 13.0727, 80.2105)] } });
    const result = await findNearbyGovernmentHospitals(f, { locality: 'Arumbakkam' });
    expect(result.status).toBe('ok');
  });

  it('speaks addresses without PIN codes or "Chennai"', async () => {
    const { spokenAddress } = await import('../../supabase/functions/_shared/hospital-finder');
    expect(
      spokenAddress({
        address: '305 Osh Rd, Royapuram, Old Washermanpet, Chennai, Tamil Nadu 600001',
        locality: null,
      }),
    ).toBe('305 Osh Rd, Royapuram, Old Washermanpet');
    expect(
      spokenAddress({
        address: 'No 1 KVK Samy street,Siddha oragadam, Ambattur Ch-53',
        locality: null,
      }),
    ).toBe('No 1 KVK Samy street,Siddha oragadam, Ambattur');
    expect(spokenAddress({ address: null, locality: 'Periyar Nagar' })).toBe('Periyar Nagar');
  });
});

describe('map services failing', () => {
  it('gives no made-up distance from the directory fallback and does not cache it', async () => {
    const routes: Record<string, Reply> = { nominatim: 'fail' };
    const f = finder(routes);
    const first = await findNearbyGovernmentHospitals(f, {
      locality: 'Anna Nagar',
      category: 'hospital',
    });
    if (first.status !== 'ok') throw new Error(first.status);
    expect(first.origin.source).toBe('directory');
    expect(first.results[0].distance_km).toBeNull();
    expect(first.nearest_summary.en).not.toContain('km');
    // The map service recovers: the next search uses it again.
    delete routes.nominatim;
    routes['q=Anna Nagar'] = { body: ANNA_NAGAR };
    const second = await findNearbyGovernmentHospitals(f, {
      locality: 'Anna Nagar',
      category: 'hospital',
    });
    if (second.status !== 'ok') throw new Error(second.status);
    expect(second.origin.source).toBe('openstreetmap');
    expect(second.results[0].distance_km).toBe(1.5);
  });
});
