# NALAM Phase 1: Tamil Nadu public-health intelligence research

**Updated 29 Nov 2026.** Five-year window: **2021–2025** (latest complete years). 2026 figures appear only where the source labels them provisional or partial.
**Scope:** aggregated public data only. No Aadhaar, voter, phone or patient-level data was sought or used.
**Evidence rule:** every figure comes from a downloaded official file (see [DATA_INVENTORY.md](DATA_INVENTORY.md)) and is reproduced in [`processed/`](../processed). Nothing is interpolated. Where two official sources disagree, both are shown. Reported cases are not prevalence.

---

## 1. Executive summary

- **A Tamil Nadu five-year disease dataset now exists:** [`processed/tn_disease_dataset_2021_2025.csv`](../processed/tn_disease_dataset_2021_2025.csv) has 109 sourced rows covering 29 conditions, with names kept as each source publishes them. Where national (NCVBDC) and state (Tamil Nadu Health Department, from IHIP) figures overlap, they agree exactly or within 1–3 cases. The exception is **2025 dengue: 23,407 (NCVBDC) against 25,521 (state)**.
- **By reported case volume:** acute respiratory infection (896,018 in 2021) and acute diarrhoeal disease (183,430) dominate. Next come typhoid (29,920 in 2023), dengue (27,378 in 2024) and snakebite (19,795 in 2023).
- **Rising diseases:**
  - Dengue went from 6,039 (2021) to 27,378 (2024). Tamil Nadu became the highest-reporting state in India in 2025.
  - **Leptospirosis almost quadrupled:** 1,046 (2021) to 3,918 (2024), then 2,818 (2025).
  - Hepatitis A more than doubled from 2023 to 2024 (1,652 to 3,740).
  - Measles: 1,137 cases in 2023.
- **Monthly data:** malaria is the only disease with an official Tamil Nadu monthly series. It peaks in **July and August** every year (2023, 2024, 2025). No monthly series was found for dengue or any other disease.
- **District data:**
  - **Malaria by district for all 38 districts (2024, 2025):** Chennai alone had 140 of 347 cases (2024) and 114 of 324 (2025), nearly all locally acquired.
  - Other district-level evidence: JE-affected districts, filariasis-endemic districts, cyclone-camp morbidity and Varumun Kappom camps.
  - **No district-level dengue, leptospirosis or typhoid figures are published.**
- **Facilities:**
  - District counts are reconciled: 8,713 sub-centres, 1,886 PHCs, 400 CHCs (31 Mar 2022).
  - The state reports 2,336 PHCs including urban ones (2026-27).
  - **No geocoded or addressed PHC list was obtainable**; data.gov.in serves one only through a registered API key.
- **Camps:**
  - Five years of statewide camp totals, Varumun Kappom by district for 2024-25, and a new multi-speciality camp scheme (2 Aug 2025) with its allocation rules.
  - Only one recurring schedule is published: antenatal camps on the 9th and 24th of each month. No dated future camp calendar was found.
- **IDSP weekly outbreak reports and the CBHI website were temporarily inaccessible** from both connections tested (office network and mobile data, 29 Nov 2026). The cause was not determined. A copy of CBHI's National Health Profile 2022 was obtained from NHM Tamil Nadu instead.

## 2. Tamil Nadu five-year disease analysis (2021–2025)

### 2.1 Vector-borne and zoonotic diseases

| Disease (source)                           | 2021        | 2022        | 2023        | 2024            | 2025           |
| ------------------------------------------ | ----------- | ----------- | ----------- | --------------- | -------------- |
| Dengue cases / deaths (NCVBDC)             | 6,039 / 8   | 6,430 / 8   | 9,121 / 12  | **27,378 / 13** | 23,407 / 12    |
| Dengue cases (TN Health Dept, IHIP)        | 6,039       | 6,430       | 9,121       | 27,378          | **25,521**     |
| Chikungunya suspected / confirmed (NCVBDC) | 3,654 / 153 | 4,365 / 181 | 4,805 / 222 | 3,091 / 674     | 3,493 / 580    |
| Malaria positive (NCVBDC)                  | —           | 354         | 385         | 347             | 324 (2 deaths) |
| Malaria (TN Health Dept)                   | 772         | 354         | 384         | 347             | 321            |
| Japanese encephalitis cases (NCVBDC / TN)  | 37 / 38     | 28 / 28     | 20 / 19     | 47 / 47         | 65 / 65        |
| **Leptospirosis** cases (TN Health Dept)   | 1,046       | 2,612       | 3,002       | **3,918**       | 2,818          |
| Rabies deaths (TN Health Dept)             | 19          | 28          | 18          | 43              | 34             |

- **2026, partial:** dengue 5,610 (to 6 May, state) and 15,036 (to 30 Sep, NCVBDC, provisional); leptospirosis 966 (to 6 May).
- **Rabies:** the state table's title says deaths while its column header says cases. The National Health Profile shows 19 cases and 19 deaths for 2021, consistent with deaths.

![Tamil Nadu dengue](charts/tn_dengue_2013_2025.svg)
![Leptospirosis](charts/tn_leptospirosis_2015_2025.svg)
![Chikungunya](charts/tn_chikungunya_2021_2025.svg)

### 2.2 Other communicable diseases

| Disease                                         | 2021 (NHP, provisional) | 2023 (IHIP) | 2024 (IHIP) |
| ----------------------------------------------- | ----------------------- | ----------- | ----------- |
| Acute respiratory infection                     | 896,018 (542 deaths)    | —           | —           |
| Acute diarrhoeal disease                        | 183,430 (30 deaths)     | —           | —           |
| Enteric fever (typhoid)                         | 21,921                  | 29,920      | 26,094      |
| Pneumonia (all causes)                          | 15,797 (3,701 deaths)   | —           | —           |
| Viral hepatitis, all (NHP) / Hepatitis A (IHIP) | 1,158                   | 1,652       | 3,740       |
| Hepatitis E                                     | —                       | 171         | 137         |
| Influenza A (H1N1)                              | —                       | 3,544       | 1,777       |
| Measles                                         | 23                      | 1,137       | 792         |
| Cholera                                         | 0                       | 28          | 73          |
| Snakebite                                       | —                       | 19,795      | 16,144      |

- The NHP and IHIP figures come from different reporting systems (monthly health condition reports against IHIP), so they shouldn't be read as one continuous series.
- 2020 NHP figures are in the processed file; for example, ARI was 1,458,461.
- **IHIP 2025:** the column labelled "2025" in the 2026-27 budget repeats the January–March 2025 values from the 2025-26 edition, so it is treated as **partial-year**.
- **2026 to May:** measles 312, typhoid 5,804.

### 2.3 Seasonality (Tamil Nadu, malaria)

![TN malaria monthly](charts/tn_malaria_monthly_2023_2025.svg)

| Month          | Jan | Feb | Mar | Apr | May | Jun | Jul    | Aug    | Sep | Oct | Nov | Dec |
| -------------- | --- | --- | --- | --- | --- | --- | ------ | ------ | --- | --- | --- | --- |
| 2023 (Jan–Sep) | 24  | 17  | 18  | 11  | 31  | 43  | 37     | **50** | 39  |     |     |     |
| 2024           | 8   | 10  | 10  | 15  | 27  | 33  | 58     | **64** | 42  | 33  | 28  | 19  |
| 2025 (Jan–Oct) | 9   | 5   | 16  | 20  | 26  | 39  | **49** | 47     | 41  | 34  |     |     |

- **Verification:** 2024 months sum to 347 (the official annual total). 2025 January–October sums to 286, matching NCVBDC's separate cumulative report.
- **Not usable:** the 2020, 2021, 2022 and 2026 reports print charts without values.
- **Finding:** malaria in Tamil Nadu rises from May and peaks in **July–August**.
- **Not known:** dengue's monthly pattern can't be established from public data. NALAM must not state a dengue season until monthly data is obtained.

### 2.4 Districts

**Malaria by district (NCVBDC annual reports):**

|                           | 2024                                                           | 2025                                                                               |
| ------------------------- | -------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| State total               | 347 (139 local, 208 imported)                                  | 324 (local/imported split ±3, see QA)                                              |
| Chennai                   | **140** (135 local)                                            | **114** (all local)                                                                |
| Next highest              | Coimbatore 33, Vellore 19, Tiruchirappalli 18, Thoothukkudi 14 | Coimbatore 31, Tiruchirappalli 22, Vellore 19, Tiruvannamalai 16, Kanniyakumari 15 |
| Districts with zero cases | 5 of 38                                                        | 9 of 38                                                                            |

![Malaria districts 2025](charts/tn_malaria_districts_2025.svg)

**Other district evidence:**

- **Japanese encephalitis:** 14 districts reported cases in the state's 2026-27 budget: Ariyalur, Kallakurichi, Perambalur, Viluppuram, Cuddalore, Tiruvannamalai, Virudhunagar, Tiruchirappalli, Thanjavur, Tiruvarur, Madurai, Pudukkottai, Karur and Tiruvallur. A JE vaccination campaign for ages 1–15 is under way there.
- **Lymphatic filariasis:** endemic in 25 districts (NCVBDC).
- **Malaria-free status:** the state says 33 of 38 districts have "attained malaria-free status". The other 5 are Chennai, Chengalpattu, Kanniyakumari, Ramanathapuram and Thoothukkudi.
  - **Inconsistency to resolve:** the national 2025 district table records local cases in three of the "malaria-free" districts: Coimbatore 7, Tiruchirappalli 13 and Tiruvannamalai 9. The state's definition of "malaria-free" isn't given.
- **Cyclone Fengal camps** (1–13 Dec 2024, 14 districts): 40,898 ARI, 3,914 fever and 412 diarrhoea cases seen. Villupuram had 19,074 ARI cases.
- **Malaria surveillance:** NCVBDC listed 21 (2024) and 20 (2025) Tamil Nadu districts with decreased surveillance, both including Chennai and Thanjavur.
- **Not published by district:** dengue, leptospirosis, typhoid, hepatitis, ARI and diarrhoea.

### 2.5 Changes and reporting effects

- **IHIP replaced weekly IDSP reporting:** NHM Tamil Nadu says IHIP launched on 1 April 2021, with daily reporting from government and private institutions. That page carries AI-drafting artefacts, so the date needs confirming. Increases after 2021, especially dengue, leptospirosis and hepatitis A, may partly reflect wider reporting.
- **COVID-era effect:** 2020–2021 respiratory and pneumonia figures fall in the COVID period; the 3,701 pneumonia deaths in 2021 should be read in that context.
- **Chikungunya:** confirmed cases tripled in 2024 while suspected cases fell, which is consistent with more laboratory testing.
- **Malaria testing** is stable at about 12.6 million tests a year, so the low case numbers are not a testing collapse.

## 3. Data source inventory

| Source                            | Dataset                                                                                   | Date range       | Geography                | Format  | Download                                                                                                                                                                    | Access status                                                                   |
| --------------------------------- | ----------------------------------------------------------------------------------------- | ---------------- | ------------------------ | ------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| NCVBDC                            | Dengue, chikungunya (state)                                                               | 2021–2026        | State                    | PDF     | [dengue](https://ncvbdc.mohfw.gov.in/WriteReadData/l892s/74700484051795670040.pdf), [chikungunya](https://ncvbdc.mohfw.gov.in/WriteReadData/l892s/76722404501795694440.pdf) | Public, downloaded                                                              |
| NCVBDC                            | Malaria situation (state)                                                                 | 2022–2026        | State                    | PDF     | [PDF](https://ncvbdc.mohfw.gov.in/WriteReadData/l892s/99435936561795680335.pdf)                                                                                             | Public, downloaded                                                              |
| NCVBDC                            | **Malaria annual reports with district tables**                                           | 2024, 2025       | **District**             | PDF     | [2024](https://ncvbdc.mohfw.gov.in/Doc/Malaria-Annual-Report-2024.pdf), [2025](https://ncvbdc.mohfw.gov.in/WriteReadData/l892s/87226817751785920429.pdf)                    | Public, downloaded                                                              |
| NCVBDC                            | **Monthly malaria (state category reports)**                                              | 2020–2026        | **State, monthly**       | PDF     | [index](https://ncvbdc.mohfw.gov.in/index1.php?lang=1&level=1&sublinkid=5879&lid=3957)                                                                                      | Public, 22 downloaded; the CAT 1 December 2021 file returned 404                |
| NCVBDC                            | Japanese encephalitis                                                                     | 2018–2026        | State                    | HTML    | [page](https://ncvbdc.mohfw.gov.in/index1.php?lang=1&level=2&sublinkid=5917&lid=4001)                                                                                       | Public, downloaded                                                              |
| NCVBDC                            | District-level malaria cases and deaths (linked file)                                     | —                | District                 | PDF     | linked file returns 404                                                                                                                                                     | Unavailable                                                                     |
| TN Health & FW Dept               | **Performance budgets 2022-23, 2025-26, 2026-27** (IHIP disease tables, camps, hospitals) | 2015–2026        | State; district tables   | PDF     | [archive](https://www.tn.gov.in/document.php?dep_id=MTE=&year=MjAyNS0yMDI2&cate_name=YWxs)                                                                                  | Downloaded; the 2021-22, 2023-24 and 2024-25 budget files returned 404          |
| TN Health & FW Dept               | Policy notes 2021-22 to 2026-27                                                           | 2021–2026        | State                    | PDF     | same archive                                                                                                                                                                | Downloaded                                                                      |
| TN DPH&PM                         | Dengue, malaria (Chennai/rural/urban), JE                                                 | to 2021          | State                    | HTML    | [dengue](https://tnhealth.tn.gov.in/tngovin/dph/dphdbdengue.php)                                                                                                            | Downloaded; not updated after 2021                                              |
| NHM Tamil Nadu                    | **National Health Profile 2022 (copy)**, RHS 2022-23, health dossier                      | 2020–2023        | State                    | PDF     | [key statistics](https://nhm.tn.gov.in/key-statistics/)                                                                                                                     | Downloaded; RHS 2022-23 is a scanned image                                      |
| TN Dept of Economics & Statistics | Statistical Handbook chapters 2 and 14                                                    | 2020-21, 2022-23 | District (beds, doctors) | PDF     | [ch. 14](https://www.des.tn.gov.in/sites/default/files/2025-07/14.%20MEDICAL%20AND%20HEALTH.pdf)                                                                            | Downloaded; the downloads index timed out                                       |
| MoHFW (HMIS)                      | Rural Health Statistics 2021-22                                                           | 31 Mar 2022      | District                 | PDF     | [PDF](https://hmis.mohfw.gov.in/downloadfile?fileid=34)                                                                                                                     | Downloaded                                                                      |
| Central TB Division               | India TB Report 2023, 2024                                                                | 2022–2023        | State                    | PDF     | [index](https://tbcindia.mohfw.gov.in/annual-reports/)                                                                                                                      | Downloaded; no Tamil Nadu district tables found                                 |
| IDSP                              | Weekly outbreak reports                                                                   | 2020–2025        | District                 | PDF     | idsp.mohfw.gov.in                                                                                                                                                           | **Temporarily inaccessible** from both tested connections; cause not determined |
| CBHI                              | National Health Profile 2023                                                              | 2022             | State                    | PDF     | cbhidghs.mohfw.gov.in                                                                                                                                                       | **Temporarily inaccessible**; the 2022 edition was obtained via NHM Tamil Nadu  |
| IHIP                              | Surveillance data                                                                         | —                | District                 | Web app | ihip.mohfw.gov.in                                                                                                                                                           | Login required                                                                  |
| data.gov.in                       | Hospital directory with geocodes; Madurai PHC list                                        | monthly; 2017-18 | Facility                 | API     | [resource](https://data.gov.in/resource/nin-health-faclities-geo-code-and-additional-parameters-updated-till-last-month)                                                    | Registered API key required; not obtained                                       |
| Ayushman Shivir (MoHFW)           | Health camp records                                                                       | —                | Facility                 | Web app | ayushmanshivir.mohfw.gov.in                                                                                                                                                 | JavaScript-only; no records retrievable                                         |

## 4. Downloaded dataset inventory

- **78 files downloaded; 15 attempts failed** or were inaccessible.
- Every attempt is listed in [DATA_INVENTORY.md](DATA_INVENTORY.md). It is generated from `raw/manifest_annotated.csv`, which records URL, retrieval time, file name, format, size, SHA-256, coverage, access status and limitations.
- The original files (one subfolder per source) and the manifest live in this research folder's `raw/` directory, which is git-ignored. Re-create them with `scripts/fetch.py` and `scripts/inventory.py` (see the commands below).

**Structured outputs** (`processed/`):

| File                                                                                                                                            | Content                                                                                | Verification                                                    |
| ----------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- | --------------------------------------------------------------- |
| `tn_disease_dataset_2021_2025.csv`                                                                                                              | **Consolidated Tamil Nadu dataset**, 109 rows, 29 conditions, all sources labelled     | Built only from the files below                                 |
| `tn_cross_source_comparison.csv`                                                                                                                | NCVBDC vs state figures                                                                | Differences listed in section 2                                 |
| `tn_malaria_monthly_2020_2026.csv`                                                                                                              | Tamil Nadu monthly malaria (values for 2023, 2024, 2025)                               | 2024 = annual total; 2025 = separate report                     |
| `tn_malaria_by_district_2024_2025.csv`                                                                                                          | 38 districts × 2 years                                                                 | Totals = state total row; 2025 local/imported split ±3 (source) |
| `tn_health_dept_disease_by_year.csv`                                                                                                            | State IHIP tables: dengue, chikungunya, malaria, JE, leptospirosis, rabies (2015–2026) | Matches NCVBDC within 0–3 except dengue 2025                    |
| `tn_ihip_communicable_diseases_2023_2026.csv`                                                                                                   | 13 diseases (typhoid, hepatitis, H1N1, measles, cholera, snakebite…)                   | 2025 column flagged partial                                     |
| `tn_nhp2022_communicable_diseases_2020_2021.csv`                                                                                                | 18 diseases × 2 years from the National Health Profile                                 | 2021 provisional                                                |
| `tn_camp_records.csv`                                                                                                                           | Camp programmes and totals                                                             | Quoted figures with source                                      |
| `india_*_by_state_*.csv`                                                                                                                        | National comparison tables                                                             | Sums equal printed national totals                              |
| `tn_rhs_2022_facilities_by_district.csv`, `tn_varumun_kappom_camps_2024_25_by_district.csv`, `tn_fengal_cyclone_camps_dec_2024_by_district.csv` | District facility counts and camp tables                                               | Sums equal printed totals                                       |
| `QA_*.txt`                                                                                                                                      | All reconciliation checks                                                              | —                                                               |

Licence: these are Government of India and Tamil Nadu publications. tnhealth.tn.gov.in prohibits bulk copying for mass circulation, so use with attribution for internal analysis and confirm terms before redistribution.

## 5. Government healthcare facility inventory

| Dataset                                   | Coverage                                                                                                                             | Name | Address | Type   | Phone | Lat/long | Status                         |
| ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ | ---- | ------- | ------ | ----- | -------- | ------------------------------ |
| Rural Health Statistics 2021-22           | 38 districts, counts                                                                                                                 | —    | —       | counts | —     | —        | Downloaded, reconciled         |
| Policy note 2026-27                       | State: 2,336 PHCs (1,408 additional, 424 upgraded, 465 urban), 39 urban CHCs, 9,330 sub-centres, 708 urban health & wellness centres | —    | —       | counts | —     | —        | Downloaded                     |
| DM&RHS (2026-27 budget)                   | 37 headquarters hospitals, 199 taluk, 59 non-taluk, 7 women & children hospitals                                                     | —    | —       | counts | —     | —        | Downloaded                     |
| Statistical Handbook ch. 14               | District beds, doctors, population ratios                                                                                            | —    | —       | —      | —     | —        | Downloaded                     |
| Sentinel hospitals (TN DPH, NCVBDC)       | 30 dengue/chikungunya sites, 7 JE sites                                                                                              | ✓    | partial | ✓      | —     | —        | Downloaded                     |
| data.gov.in hospital directory (geocoded) | All India                                                                                                                            | ✓    | ✓       | ✓      | ✓     | ✓        | **Registered API key needed**  |
| NHM Tamil Nadu equipment lists            | Subsets of PHCs                                                                                                                      | ✓    | some    | ✓      | —     | —        | Partial; one link returned 404 |

**Conclusion:** no complete, official, addressed or geocoded list of Tamil Nadu PHCs was obtained. NALAM must not name a "nearest PHC" yet.

## 6. Government campaign inventory

| Programme                               | Period                    | Record                                                                                                 | Schedule?                      |
| --------------------------------------- | ------------------------- | ------------------------------------------------------------------------------------------------------ | ------------------------------ |
| Mobile Medical Units                    | 2021-22 to 2025-26        | 2.41, 2.57, 2.44, 2.35 and 2.29 lakh camps; 1.84 to 2.03 crore beneficiaries a year                    | No                             |
| Kalaignarin Varumun Kappom Thittam      | 2021-22, 2022-23, 2024-25 | 1,248, 1,502 and 1,609 camps; **district table for 2024-25** (Chennai: target 15, held 0)              | No                             |
| Multi-speciality camps                  | From 2 Aug 2025           | 1,256 camps planned: 3 per block in 388 blocks, 77 in corporations, 15 in Greater Chennai (1 per zone) | Allocation rule only, no dates |
| Cyclone Fengal special camps            | 1–13 Dec 2024             | 7,870 camps; district table                                                                            | Historical                     |
| Intensified Diarrhoea Control Fortnight | 16 Jun – 31 Jul 2025      | 48.81 lakh households                                                                                  | Annual                         |
| JE vaccination campaign                 | Current                   | Children 1–15 in 14 JE districts                                                                       | Districts named, no dates      |
| Sparsh Leprosy Awareness Campaign       | 30 Jan – 13 Feb 2026      | 53 new cases                                                                                           | Historical                     |
| PMSMA antenatal camps                   | Recurring                 | 9th and 24th of every month                                                                            | **Yes**                        |
| Tribal Mobile Medical Units             | 2025-26                   | 10,219 camps                                                                                           | No                             |

## 7. Recommended pilot district: Chennai (conditional)

The district-level evidence now favours Chennai more clearly:

- It is the only district with a substantial, recurring, **locally transmitted** disease burden in district data: 135 of 139 local malaria cases statewide in 2024, and 114 local cases in 2025.
- It has a long historical malaria series (2010–2021, TN DPH).
- It is one of the 5 districts the state says have not reached malaria-free status.
- It hosts major sentinel and referral sites.
- It contributes heavily to dengue, though by district this is unverified because no district dengue data is public.

**Condition:** Greater Chennai Corporation's ward-level data and its urban PHC list are needed (its website was down during this research).

**Alternative:** if that partnership isn't possible, Thanjavur. It has a rural PHC network, a JE-affected district, filariasis endemicity, 63 Varumun Kappom camps in 2024-25, and is already in NALAM's seed data. Its disease evidence is limited to malaria (9 cases in 2025) and district lists.

## 8. NALAM intelligence design (what the data supports)

| Capability                                                                     | Supported now                                                                                        | Needs                                       |
| ------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------- | ------------------------------------------- |
| State disease awareness (dengue, leptospirosis, typhoid, hepatitis A, measles) | **Yes**, with year and source                                                                        | —                                           |
| Seasonal timing                                                                | **Malaria only** (July–August peak)                                                                  | Monthly dengue and leptospirosis data       |
| District awareness                                                             | **Malaria only** (2024–2025), plus district lists (JE, filariasis)                                   | District data for other diseases            |
| Nearest facility                                                               | No                                                                                                   | A geocoded official list                    |
| Camp notifications                                                             | Antenatal camp dates only                                                                            | A forward camp calendar from the department |
| Local-language voice                                                           | Advisories can be authored now from the processed tables, in Tamil and English, with source and date | Human review of Tamil wording               |

- **Contact lists** must come from a consent-based opt-in under a departmental agreement, never from Aadhaar, voter or phone databases.
- Store only the phone number, consent record and district or ward; keep health answers separate from identity (DPDP Act 2023).

## 9. Data gaps and permissions

| Information                                                                                                | Status                           | Route                                                                                                         |
| ---------------------------------------------------------------------------------------------------------- | -------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| Statewide annual disease figures                                                                           | **Public, obtained**             | —                                                                                                             |
| Tamil Nadu monthly malaria                                                                                 | **Public, obtained** (2023–2025) | —                                                                                                             |
| District malaria                                                                                           | **Public, obtained** (2024–2025) | —                                                                                                             |
| District or monthly dengue, leptospirosis, typhoid, ARI, ADD                                               | Not public in accessible form    | IDSP weekly reports (temporarily inaccessible: retry later), IHIP (login), or a DPH&PM data-sharing agreement |
| Geocoded facility list                                                                                     | Public through an API            | Free data.gov.in registration (your action)                                                                   |
| Forward camp calendar                                                                                      | Not public                       | Department feed                                                                                               |
| Chennai ward-level data                                                                                    | Not obtained                     | Greater Chennai Corporation                                                                                   |
| Source inconsistencies (dengue 2025; "malaria-free" districts with local cases; 2025 local/imported split) | Documented                       | Clarify with DPH&PM / NCVBDC                                                                                  |

## 10. Next steps

1. **Load into NALAM's reference tables** the verified statewide figures and the Chennai malaria evidence, with source and date. Keep the 2025 dengue figure from both sources until clarified.
2. **Your action:** register a free data.gov.in account so the geocoded facility directory can be pulled.
3. **Retry IDSP and CBHI later** (not repeatedly today). IDSP's 2021–2025 weekly outbreak reports would add district outbreak events for every disease.
4. **With your approval**, request from DPH&PM and Greater Chennai Corporation: district and ward monthly dengue, leptospirosis and fever counts; a forward camp calendar; and the verified facility list.
5. Re-run the scripts quarterly.

## Honest assessment

**Can NALAM's first district-level pilot be built from the data obtained? Partly, and only for Chennai and malaria at district level.**

- **What the data now supports:**
  - A credible statewide awareness layer: five years of sourced figures for 29 conditions, including the rising dengue and leptospirosis burden.
  - One verified seasonal pattern: malaria peaking in July and August.
  - District malaria evidence that clearly identifies Chennai.
- **What it does not support:** district or ward statements about dengue, leptospirosis or typhoid; dengue timing; nearest-facility directions; and upcoming camp dates.
- **How to fill the gaps:** those need a geocoded facility list (data.gov.in registration), IDSP weekly reports once accessible, and a data-sharing partnership with Tamil Nadu DPH&PM and Greater Chennai Corporation.

## Reproducing

```
python -I scripts/fetch.py scripts/sources-batch1.json   # and batch2 to batch5
python -I scripts/extract.py
python -I scripts/build_dataset.py
python -I scripts/charts.py
python -I scripts/inventory.py
```

Requires Python 3 with `requests` and `pandas`, and `pdftotext`.
