# Chennai government healthcare facility directory

A directory of government healthcare facilities in Greater Chennai, built from official sources
for NALAM's hospital finder. **It is not exhaustive**; known gaps are listed in
`report/DATA_QUALITY.md`.

## Result (2026-11-29)

| Category                                                     | Records                             | Recommended to callers |
| ------------------------------------------------------------ | ----------------------------------- | ---------------------- |
| A. Major government hospital                                 | 1                                   | 1                      |
| B. Medical college hospital                                  | 4                                   | 4                      |
| C. Peripheral hospital                                       | 5                                   | 4                      |
| D. Maternity hospital (3 state + 5 GCC units)                | 8                                   | 8                      |
| E. Children's hospital                                       | 1                                   | 1                      |
| F. Specialty hospital                                        | 9                                   | 7                      |
| G. Urban Community Health Centre                             | 14                                  | 12                     |
| H. Urban Primary Health Centre                               | 140                                 | 114                    |
| I. Other government primary (staff dispensaries, restricted) | 12                                  | 0                      |
| X. Central government (ESI, railway; restricted eligibility) | 3                                   | 0                      |
| **Total**                                                    | **197 records, 186 physical sites** | **151**                |

"Recommended" means public access, ownership verified in an official source, and a plausible
location. Specialty hospitals are recommended only when a caller asks for that kind of care.

## Sources (`data/source_register.csv`)

| ID     | Source                                                                        | Used for                                                                         |
| ------ | ----------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| S1     | GCC "List of Govt Hospitals, Central Govt & ESI Hospital"                     | 19 rows (17 unique) with official coordinates                                    |
| S2     | Tamil Nadu Directorate of Medical Education institution list (undated, older) | State ownership of teaching, specialty and peripheral hospitals; 12 dispensaries |
| S3     | Chennai District hospital directory (3 pages)                                 | Phone numbers of 10 government hospitals; private entries ignored                |
| S4     | GCC UCHC and maternity/EmOC PDF                                               | 14 UCHCs, 5 maternity units, 24x7 status                                         |
| S5     | NHM Tamil Nadu NUHM page                                                      | Counts only (conflicts recorded)                                                 |
| S6     | GCC UPHC PDF                                                                  | 140 UPHCs with zone, division and address                                        |
| S7     | Tamil Nadu Health & FW performance budget 2022–23                             | Hospital groupings; the only mention of a Saidapet peripheral hospital           |
| S8, S9 | Guindy hospital website; news report of its opening                           | Secondary evidence only                                                          |

All sources except S7 are undated, so a facility may have moved, closed or been renamed.

## Method

1. `scripts/fetch.py` downloads the sources to `raw/` with a manifest (URL, time, status, size).
2. PDFs were read both as text (`pdftotext`) and as page images. Hospital rows were transcribed
   by hand into `scripts/sources.py`, each with its source IDs. Addresses are kept verbatim, and
   conflicts between sources are recorded rather than resolved.
3. `scripts/build_directory.py` parses the 140 UPHC rows and assigns categories. It merges
   duplicates: the same hospital in several sources becomes one record with aliases, and the
   two exact duplicates in S1 are merged. A UCHC or maternity unit at a UPHC's address keeps its
   own record but shares a `site_id`.
4. `scripts/geocode.py` places facilities without official coordinates using OpenStreetMap
   Nominatim. It tries the address, then the locality, then the PIN code, and records the query
   and an accuracy level (`official`, `street`, `locality`, `postcode`).
5. Sanity check: any geocoded centre more than 6 km from the median of its own GCC zone is
   flagged `location_suspect` (25 records) and not recommended until corrected.
6. Outputs:
   - `data/chennai_gov_facilities.{csv,json}`
   - `data/source_register.csv`
   - `data/source_conflicts.csv`
   - `report/DATA_QUALITY.md`
   - `supabase/seed_gov_facilities.sql`, generated by `scripts/import-facilities.ts`

## Accuracy

Only the 17 hospitals in S1 have official coordinates. Most UPHC and UCHC positions are
**neighbourhood centres** from OpenStreetMap, so they can be off by a few hundred metres to a
couple of kilometres. The finder therefore speaks of them as "about", and its directions links
use the facility's name and address rather than the approximate point.

## Rebuild

```
python -I research/chennai-facilities/scripts/fetch.py
pdftotext -enc UTF-8 -raw research/chennai-facilities/raw/gcc/UPHC.pdf research/chennai-facilities/text/UPHC.raw.txt
python -I research/chennai-facilities/scripts/geocode.py
python -I research/chennai-facilities/scripts/build_directory.py
npx tsx scripts/import-facilities.ts
```

`raw/` and `text/` are not committed; they are re-created by the first two commands.
