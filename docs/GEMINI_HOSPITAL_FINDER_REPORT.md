# Gemini Live and Chennai government hospital finder: implementation report

Date: 2026-11-29. Nothing was deployed, committed, or sent to a phone. No Twilio function was changed.

## Delivered

| #   | Deliverable                                             | Where                                                                                             | Status                                                                                                        |
| --- | ------------------------------------------------------- | ------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| 1   | Gemini Live browser voice (native audio, Tamil/English) | `gemini-live-adapter.ts`, `gemini-live-settings.ts`; [WEB_VOICE_GEMINI.md](WEB_VOICE_GEMINI.md)   | Working; tested with real audio, including a real browser                                                     |
| 2   | Deepgram fallback                                       | `WEB_VOICE_PROVIDER=deepgram`; code and credentials unchanged                                     | Kept; its tests pass                                                                                          |
| 3   | Verified Chennai government healthcare directory        | `research/chennai-facilities/`                                                                    | 197 records, 186 sites, 151 recommendable; not exhaustive                                                     |
| 4   | CSV and JSON datasets, source register, conflicts       | `research/chennai-facilities/data/`                                                               | Done                                                                                                          |
| 5   | Supabase schema, RLS and seed                           | `supabase/migrations/202611290010_gov_facility_directory.sql`, `supabase/seed_gov_facilities.sql` | Tested on real Postgres (PGlite); not applied to your Supabase project                                        |
| 6   | `find_nearby_government_hospitals`                      | `hospital-finder.ts`, relay wiring in `web-voice-core.ts`                                         | Working                                                                                                       |
| 7   | Google Maps integration                                 | Geocoding, Routes, Places (admin discovery), Maps URLs                                            | Implemented; **not run against Google**, because no Maps key exists. The free OpenStreetMap fallback is live. |
| 8   | Natural Tamil–English hospital recommendations          | Prompt section "FINDING A GOVERNMENT HOSPITAL"                                                    | Tested with real audio                                                                                        |
| 9   | Dashboard hospital directory and map                    | `apps/dashboard/src/HospitalDirectoryPage.tsx`                                                    | Done (Leaflet with OpenStreetMap tiles)                                                                       |
| 10  | Automated tests and production build                    | `npm run verify`                                                                                  | Passes                                                                                                        |
| 11  | Source register and data-quality report                 | `data/source_register.csv`, `report/DATA_QUALITY.md`                                              | Done                                                                                                          |
| 12  | This report                                             |                                                                                                   |                                                                                                               |

## Existing files changed

- `supabase/functions/_shared/web-voice-core.ts`: runs the finder tool, with a GPS request
  only after consent, and a release on session end. Reports the provider to the page. Derives
  missing symptom flags, which fixes an existing bug where symptom reports were not saved.
- `supabase/functions/_shared/web-voice-settings.ts`: adds the finder tool in place of the
  browser's `find_facility`, which never found anything.
- `supabase/functions/_shared/web-voice-script.ts`: adds the hospital-finding rules, and rules
  for urgent hand-off and for not repeating questions.
- `scripts/web-voice-server.ts`, `scripts/web-voice-host.ts`,
  `supabase/functions/web-voice/index.ts`: provider selection, the Gemini connection and the finder.
- `apps/dashboard/src/WebVoicePage.tsx`: provider label, GPS prompt, facility results with
  directions links, and a consent notice that no longer says "Deepgram".
- `apps/dashboard/src/App.tsx` and `styles.css`: adds the Hospital directory page.
- `.env.example`, `.prettierignore`, `docs/WEB_VOICE_DEMO.md`, `tests/unit/web-voice-settings.test.ts`.
- `package.json`: adds `leaflet`, plus dev-only `@electric-sql/pglite` and `@types/leaflet`.

## Tests

`npm run verify`: format, lint, typecheck, 114 unit tests, 93 integration tests, Python tests, 4
browser tests and the build all pass. The new suites cover:

- the Gemini adapter and settings (18);
- the hospital finder and data rules (18);
- the database on real Postgres: constraints, the recommendable view, operator read-only access,
  admin writes and the audit log (5);
- relay GPS consent and fallbacks (4);
- the directory page in a browser (1).

Live checks:

- about 50 Gemini sessions with real synthesised speech;
- one real-browser session;
- live OpenStreetMap geocoding for the test places.

Distances were checked against the official coordinates. Anna Nagar Government Peripheral
Hospital is 1.5 km from the Anna Nagar centre, and spoken counts matched recomputed counts
(Arumbakkam 4, Perambur 5, Anna Nagar 3 within 5 km). The 14 cases are tabulated in
[HOSPITAL_FINDER.md](HOSPITAL_FINDER.md).

## Costs

- **Gemini Live**: about $0.05–0.08 per two-minute call on the paid tier (see WEB_VOICE_GEMINI.md).
  This session's tests used the existing key; check Google AI Studio for the actual charge.
- **Deepgram**: about 50 short syntheses for the test caller's voice, on the existing key.
- **Google Maps**: nothing spent; there is no key. With a key, India billing gives 70,000 free
  geocodes and 70,000 route-matrix elements a month. Beyond that it costs $1.50 per 1,000
  (global price: $5 after 10,000).
- **OpenStreetMap** geocoding and tiles: free, under a fair-use policy (1 request per second, no
  heavy use). For production volume, use the Google key.

## Facilities not verified or not recommended

- **Ownership not officially confirmed**: Kalaignar Centenary Super Specialty Hospital, Guindy.
  Its own website does not state ownership; news reports describe its opening by the Chief
  Minister. An administrator can verify it in the dashboard with an official source.
- **Existence or location not confirmed**: Government Peripheral Hospital, Saidapet. It appears
  only in a 2022–23 budget staffing table and has no address.
- **No address in the sources**: Tamil Nadu Government Dental College and Hospital, Purasaiwakkam
  UPHC, the "Community Nursing college" UPHC, and Sholinganallur UPHC (listed as "new site").
- **Location suspect** (geocoded more than 6 km from the rest of its zone; 25 records): Kuppam,
  Kannabiran, Vivekanandha, Tondaiyarpet, V.R. Nagar, ECR, Seven Wells, Kadappa Rangaiyya,
  Harbour, Chinthathirpet, MMA Nagar, C S Nagar, N.A.(S), Mangalapuram, Periyar Nagar (Choolaimedu),
  Kumaran Nagar, Maduravoyal, Kamarajar Salai, Nanganallur, Ekatuthangal, Pallikaranai,
  Jalladayanpet and Semmanchery UPHCs, and the TVK Nagar and Chemmancherry UCHCs.
- **Restricted access**: 12 Directorate of Medical Education staff dispensaries, ESI hospitals
  Ayanavaram and K.K. Nagar, and Perambur Railway Hospital.
- **Outside the GCC boundary**: Government Hospital for Thoracic Medicine, Tambaram.
- **Not collected**:
  - the 200 Urban Health & Wellness Centres (no public list);
  - two UCHCs that NHM counts but GCC does not list;
  - government Indian-medicine hospitals (the official page could not be reached);
  - systematic coverage outside the GCC boundary.

## Limitations

- Official coordinates exist for only 17 hospitals. Most health-centre positions are
  neighbourhood centres, so distances to them are approximate, and the agent says so.
- Sources are undated except the budget, so some facilities may have moved or been renamed.
- OpenStreetMap lacks some landmarks (e.g. "Koyambedu bus stand") and has namesakes; the
  directory is used to break ties.
- Google Geocoding, Routes and Places code paths are tested only with mocked responses.
- The migration and seed have not been applied to the real Supabase project. The Edge Function
  needs them, while the local server works from the JSON dataset.
- Gemini limits are listed in WEB_VOICE_GEMINI.md: occasional Tamil sentences to English
  callers, and an occasional missed reply that the 8 s check recovers.
- Your npm configuration fetches packages over plain HTTP (npm printed a warning during install).
  Switching the registry to `https://registry.npmjs.org/` is recommended.
