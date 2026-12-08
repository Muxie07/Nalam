# Government hospital finder (`find_nearby_government_hospitals`)

NALAM can tell a caller the nearest **verified government** hospital or health centre, from where
they say they are. Government ownership comes only from the maintained directory
(`gov_facilities`, built in `research/chennai-facilities`), never from a map search.

## What the agent does

- It searches only when the caller asks where to go, for the nearest government hospital or
  centre, how many are nearby, or for directions; or after it advised a doctor visit and the
  caller wants to know where.
- For danger signs it gives the emergency advice (hospital now or 108) **before** any search.
- It uses the area or landmark already said, and asks for one if needed. GPS is used only after
  the caller agrees aloud **and** allows the browser's location prompt. A refusal is never asked
  again, and the position is used for that one search and not stored.
- Results are spoken one at a time: name, type, area and the distance exactly as worded by the
  tool ("சுமார் ரெண்டு கிலோமீட்டர்"). It offers alternatives, and the directions links appear on screen.
- When the origin is a neighbourhood centre it says so, and offers a landmark or GPS for a
  better result. Approximate facility positions are spoken as "about".
- It never adds specialties, timings, emergency services or beds that the tool did not return, and
  never calls a UPHC a hospital.

## Search

| Step           | Detail                                                                                                                                                                                                                                                                                                           |
| -------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1. Place text  | Locality, landmark or address; limited to 120 characters; text that looks like a phone number is rejected                                                                                                                                                                                                        |
| 2. Geocode     | Google Geocoding (if `GOOGLE_MAPS_API_KEY`), then OpenStreetMap Nominatim (free, 1 request/s), then the directory's own locality names. Results outside the Chennai box are rejected. Same-named places are resolved using the directory's facilities of that locality, or the caller is asked. Cached for 24 h. |
| 3. Filter      | Only the `gov_facilities_recommendable` view: public access, verified ownership, a plausible location. Category: `hospital` = general government hospitals (major, medical college, peripheral); `any` adds UCHCs and UPHCs; `maternity`, `children` and `specialty` only when asked.                            |
| 4. Rank        | Great-circle distance; one result per physical site (a UCHC and a UPHC at one address are one place to go); default radius 5 km, 3 results                                                                                                                                                                       |
| 5. Travel time | Google Routes Compute Route Matrix, only when the caller asks and a key is set                                                                                                                                                                                                                                   |
| 6. Directions  | Google Maps URL (no key, free). Official coordinates are used directly; approximate positions use name and address so Maps finds the facility itself.                                                                                                                                                            |

Statuses returned to the model: `ok`, `ambiguous`, `need_location`, `place_not_found`,
`no_match` (suggests 104, or 108 in an emergency), `unavailable`, `gps_not_shared`, `outside_area`.

## Privacy

Only the place text (or the shared coordinates, for travel time) leaves the server. Symptoms,
names and call content are never sent to a map service. The directory tables hold reference
data only. The browser receives only the results it displays.

## Google Maps Platform (not yet enabled)

No Google Maps key exists. Everything works without one, using the free fallbacks. To enable Google:

1. Create a key in a Google Cloud project with billing. Enable only **Geocoding API** and
   **Routes API** (and **Places API (New)** if you use the admin discovery script).
2. Restrict the key to those APIs and to the server's IP address. It is server-side only and
   never goes in a `VITE_` variable.
3. Set `GOOGLE_MAPS_API_KEY` for the relay (Edge Function secret or local env). Optionally set
   `WEB_VOICE_OPENSTREETMAP=off`.
4. Watch usage in Google Cloud. The local server's `/health` also reports `mapApiCalls`.

List prices, checked 2026-11-29 (global; India billing has larger free caps):

| SKU                                           | Free per month                  | Then                         |
| --------------------------------------------- | ------------------------------- | ---------------------------- |
| Geocoding (Essentials)                        | 10,000 (India: 70,000)          | $5 per 1,000 (India: $1.50)  |
| Routes: Compute Route Matrix (Essentials)     | 10,000 elements (India: 70,000) | $5 per 1,000 (India: $1.50)  |
| Places Text Search Pro (admin discovery only) | 5,000 (India: 35,000)           | $32 per 1,000 (India: $9.60) |
| Maps URLs (directions links)                  | no key, no SKU                  | free                         |

A search costs at most one geocode (cached per place for 24 h), plus one route-matrix element per
result when travel time is asked for. The dashboard map uses OpenStreetMap tiles through Leaflet,
not the Maps JavaScript API.

## Supplementary discovery (administrators)

`scripts/discover-facility-candidates.ts "<area>"` searches Google Places for "government
hospital" near an area. Places that match a directory record (same spot, or a similar name
within 2 km) are reported as duplicates. The rest are written as **pending candidates** with
ownership `unverified`. They are never shown to callers, and they become directory records only
after an administrator adds them with an official source.

## Deploying

1. Apply `supabase/migrations/202611290010_gov_facility_directory.sql`.
2. Load the directory: `npx tsx scripts/import-facilities.ts` writes
   `supabase/seed_gov_facilities.sql` (idempotent upserts); review it, then run it in the SQL editor.
3. The Edge Function `web-voice` reads the view with the service role. Set
   `WEB_VOICE_PROVIDER`, `GEMINI_API_KEY` and, optionally, `GOOGLE_MAPS_API_KEY` as secrets.

## Tests

| #   | Case                           | Where                                                 | Result                                                                                                                  |
| --- | ------------------------------ | ----------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| 1   | Anna Nagar                     | unit (real OSM responses) + live audio + real browser | Anna Nagar Govt Peripheral Hospital, 1.5 km (matches the official coordinates); three hospitals within 5 km             |
| 2   | Arumbakkam                     | unit + live audio                                     | Four general hospitals within 5 km (independently recomputed); neighbourhood-centre caveat spoken                       |
| 3   | Specific address               | unit + live OSM                                       | Placed at address precision; no caveat                                                                                  |
| 4   | Landmark (Koyambedu bus stand) | unit + live audio                                     | Landmark precision with Google/OSM; OSM did not know "bus stand", so it fell back to the directory's Koyambedu locality |
| 5   | GPS refused                    | relay integration + live audio                        | `gps_not_shared`, nothing searched; the agent used the area instead                                                     |
| 6   | How many nearby                | unit + live audio                                     | Counts of hospitals and health centres within the radius; spoken counts matched                                         |
| 7   | Closest                        | unit                                                  | Never offers mental-health, rehabilitation, thoracic, ESI, railway or staff dispensaries for a general request          |
| 8   | Directions / travel time       | unit (Routes mocked) + live audio                     | Maps link always; road time only with Routes; without it the agent said it has no travel time                           |
| 9   | No match                       | unit                                                  | `no_match`, suggests 104                                                                                                |
| 10  | Google and OSM unavailable     | unit + relay integration                              | Directory fallback; otherwise `place_not_found` or `unavailable`                                                        |
| 11  | Duplicate external results     | unit                                                  | Matched to directory records, never added                                                                               |
| 12  | Uncertain ownership            | unit + database test                                  | Guindy KCSSH (news-only evidence) and Saidapet GPH (budget-only) are not recommended until an admin verifies them       |
| 13  | Emergency warning signs        | live audio                                            | `flag_urgent` and 108 advice before the search; ended `urgent_handed_off`                                               |
| 14  | Interruption during a search   | live audio + unit                                     | Playback cleared and the answer resumed; Gemini-cancelled tool calls are not answered                                   |

Not tested against real Google APIs, because no key exists. Their request and response handling is
covered by unit tests with the documented shapes.
