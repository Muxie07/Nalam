# Chennai government healthcare directory: data quality report

Generated 2026-11-29 by `scripts/build_directory.py` from the sources in `data/source_register.csv`.

**This directory is not exhaustive.** It contains the facilities that the official sources used here list. Known gaps are listed below.

## Counts

| Category | Facilities | With coordinates | Recommendable |
|---|---|---|---|
| A. Major government hospital | 1 | 1 | 1 |
| B. Government medical college hospital | 4 | 4 | 4 |
| C. Government peripheral hospital | 5 | 5 | 4 |
| D. Government maternity hospital | 8 | 8 | 8 |
| E. Government children's hospital | 1 | 1 | 1 |
| F. Government specialty hospital | 9 | 8 | 7 |
| G. Urban Community Health Centre (UCHC) | 14 | 14 | 12 |
| H. Urban Primary Health Centre (UPHC) | 140 | 137 | 114 |
| I. Other government primary healthcare facility | 12 | 0 | 0 |
| X. Central government hospital (restricted eligibility) | 3 | 3 | 0 |

Total records: 197; physical sites (co-located services merged): 186.

## Coordinate accuracy

| Accuracy | Records |
|---|---|
| none (not placed) | 16 |
| locality | 143 |
| official | 17 |
| postcode | 19 |
| street | 2 |

- `official`: published by GCC (S1).
- `facility`: OpenStreetMap feature matching the facility.
- `street`: the street of the address.
- `locality`: centre of the neighbourhood only; the facility may be up to a few kilometres away.

## Missing values

- No phone number: 181 of 197.
- No PIN code: 29.
- No street address: 14.
- Emergency (24x7) availability verified: 19 (only the GCC UCHC and maternity lists state it).

## Records needing review

- `TN-omandurar-mssh` Tamil Nadu Government Multi Super Speciality Hospital, Omandurar Government Estate: Shares the Omandurar estate with the Government Medical College Hospital; whether the two now operate as one institution is not stated in these sources.
- `TN-kcssh` Kalaignar Centenary Super Specialty Hospital: Government ownership is supported only by news reports (S9); the hospital website does not state it. Needs administrator verification before it is recommended.
- `TN-gph-periyarnagar` Government Peripheral Hospital, Periyar Nagar: No street address in any source; location is the Periyar Nagar locality only.
- `TN-gph-saidapet` Government Peripheral Hospital, Saidapet: Appears only in the S7 staffing table; not in the DME web list (S2) or the GCC list (S1). No address; placed at the Saidapet locality only. Not recommended until verified.
- `TN-dental` Tamil Nadu Government Dental College and Hospital: No address in the sources used; not placed on the map.
- `TN-ghtm-tambaram` Government Hospital for Thoracic Medicine, Tambaram: Tambaram is outside the Greater Chennai Corporation boundary (Tambaram City Municipal Corporation).
- `GCC-UPHC-003` Kuppam UPHC: Geocoded location is 24.0 km from the median of Thiruvottiyur zone facilities; location suspect.
- `GCC-UPHC-011` Kannabiran UPHC: Geocoded location is 17.2 km from the median of Madhavaram zone facilities; location suspect.
- `GCC-UPHC-014` Vivekanandha UPHC: Geocoded location is 8.8 km from the median of Tondiarpet zone facilities; location suspect.
- `GCC-UPHC-022` Tondaiyarpet UPHC: Geocoded location is 30.1 km from the median of Tondiarpet zone facilities; location suspect.
- `GCC-UPHC-027` V.R. Nagar HP: Geocoded location is 11.4 km from the median of Tondiarpet zone facilities; location suspect.
- `GCC-UPHC-029` Grace Garden UPHC: S6 notes the centre is presently working at another address.
- `GCC-UPHC-030` ECR UPHC: Geocoded location is 15.8 km from the median of Royapuram zone facilities; location suspect.
- `GCC-UPHC-033` Seven Wells UPHC: Geocoded location is 13.2 km from the median of Royapuram zone facilities; location suspect.
- `GCC-UPHC-037` Kadappa Rangaiyya UPHC: Geocoded location is 41.3 km from the median of Royapuram zone facilities; location suspect.
- `GCC-UPHC-038` Harbour UPHC: Geocoded location is 10.6 km from the median of Royapuram zone facilities; location suspect.
- `GCC-UPHC-039` Chinthathirpet UPHC: Geocoded location is 6.2 km from the median of Royapuram zone facilities; location suspect.
- `GCC-UPHC-050` MMA Nagar UPHC: Geocoded location is 31.8 km from the median of TVK Nagar zone facilities; location suspect.
- `GCC-UPHC-052` C S Nagar UPHC: Geocoded location is 15.2 km from the median of TVK Nagar zone facilities; location suspect.
- `GCC-UPHC-067` N.A.(S) UPHC: Geocoded location is 22.9 km from the median of Anna Nagar zone facilities; location suspect.
- `GCC-UPHC-078` Mangalapuram UPHC: Geocoded location is 6.3 km from the median of Anna Nagar zone facilities; location suspect.
- `GCC-UPHC-079` Periyar nagar UPHC: Geocoded location is 7.9 km from the median of Teynampet zone facilities; location suspect.
- `GCC-UPHC-107` Kumaran Nagar UPHC: Geocoded location is 9.8 km from the median of Kodambakkam zone facilities; location suspect.
- `GCC-UPHC-110` Maduravoyal UPHC: Geocoded location is 11.5 km from the median of Valasaravakkam zone facilities; location suspect.
- `GCC-UPHC-112` Kamarajar Salai: Geocoded location is 10.9 km from the median of Valasaravakkam zone facilities; location suspect.
- `GCC-UPHC-119` Nanganallur UPHC: Geocoded location is 8.1 km from the median of Alandur zone facilities; location suspect.
- `GCC-UPHC-120` Ekatuthangal UPHC: Geocoded location is 11.1 km from the median of Adyar zone facilities; location suspect.
- `GCC-UPHC-134` Pallikaranai UPHC: Geocoded location is 14.7 km from the median of Perungudi zone facilities; location suspect.
- `GCC-UPHC-135` Jalladayanpet UPHC: Geocoded location is 13.7 km from the median of Perungudi zone facilities; location suspect.
- `GCC-UPHC-139` Shozhinganallur UPHC: S6 gives no street address ('new site').
- `GCC-UPHC-140` Semmanchery PHC: Geocoded location is 9.0 km from the median of Sholinganallur zone facilities; location suspect.
- `GCC-UCHC-D73` GCC Urban Community Health Centre, TVK Nagar: Geocoded location is 13.3 km from the median of TVK Nagar zone facilities; location suspect.
- `GCC-UCHC-D198` GCC Urban Community Health Centre, Chemmancherry: Geocoded location is 8.9 km from the median of Sholinganallur zone facilities; location suspect.

## Conflicting official sources

| Topic | Source A | Source B | Handling |
|---|---|---|---|
| GCC UCHC count | S5 (NHM) reports 16 UCHCs in Greater Chennai Corporation | S4 (GCC) lists 14 UCHCs | Both recorded; the directory contains the 14 listed with addresses. |
| GCC maternity centre count | S5 (NHM) reports 3 maternity centres in GCC | S4 (GCC) lists 5 maternity/EmOC units | Both recorded; the directory contains the 5 listed. |
| GCC Urban Health & Wellness Centres | S5 (NHM) reports 200 U-HWCs in GCC | No official list with addresses was found | Not in the directory; listed as a known gap. |
| Peripheral hospitals | S7 (2022-23 budget) lists Government Peripheral Hospital, Saidapet | S2 (DME web page) lists only Anna Nagar, K.K. Nagar, Tondiarpet and Periyar Nagar | Saidapet included with status needs_review, placed at the Saidapet locality only, and not recommended. |

## Deduplication

- Kilpauk Medical College Hospital and ESI Hospital Ayanavaram each appear twice in S1; merged.
- Hospitals listed in several sources under different spellings (e.g. 'Govt.KGH' and 'Govt Kasturba Hospital for Women') are one record with aliases.
- 11 GCC UCHC or maternity units share an address with a UPHC; they keep separate records (different services) with a shared `site_id`, and the finder returns one result per site.

## Known gaps

- 200 Urban Health & Wellness Centres in GCC (S5) have no public list with addresses.
- Two GCC UCHCs reported by NHM (16) are not in the GCC list (14).
- Government hospitals of Indian Medicine (e.g. the Arumbakkam campus) were not added: the official IM&H page could not be reached from this connection.
- Facilities in Tambaram, Avadi and other areas outside the GCC boundary were not searched for systematically; the one found is marked `in_gcc = false`.
- No source gives opening hours, bed counts or specialties for most hospitals; those fields are left empty rather than guessed.
- Sources are undated except S7; a facility may have moved, closed or been renamed since publication.
