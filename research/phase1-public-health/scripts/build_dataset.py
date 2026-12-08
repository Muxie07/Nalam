"""Builds the consolidated Tamil Nadu disease dataset (2021-2025) from processed/ tables.

Rules: one row per source per disease per year; sources are never merged or averaged; every row
carries its status (final / provisional / partial-year) and where it came from. Run after extract.py:
`python -I research/phase1-public-health/scripts/build_dataset.py`.
"""
import csv
import pathlib

ROOT = pathlib.Path(__file__).resolve().parent.parent
P = ROOT / "processed"
YEARS = {"2021", "2022", "2023", "2024", "2025"}
NCVBDC, TNHD, CBHI = "NCVBDC (MoHFW)", "TN Health & FW Dept (IHIP)", "CBHI National Health Profile 2022"


def table(name):
    return list(csv.DictReader((P / name).open(encoding="utf-8")))


rows = []


def add(disease, year, measure, value, deaths, org, status, src, note=""):
    rows.append({"disease": disease, "year": year, "measure": measure, "value": value, "deaths": deaths,
                 "geography": "Tamil Nadu (state)", "status": status, "source_org": org, "source_file": src, "note": note})


for r in table("india_dengue_by_state_2021_2026.csv"):
    if r["state"] == "Tamil Nadu" and r["year"] in YEARS:
        add("Dengue", r["year"], "reported cases", r["cases"], r["deaths"], NCVBDC, "final (no provisional flag)", r["source_file"])
for r in table("india_chikungunya_by_state_2021_2026.csv"):
    if r["state"] == "Tamil Nadu" and r["year"] in YEARS:
        add("Chikungunya", r["year"], "suspected cases", r["suspected"], "", NCVBDC, "final (no provisional flag)", r["source_file"])
        add("Chikungunya", r["year"], "laboratory-confirmed cases", r["confirmed"], "", NCVBDC, "final (no provisional flag)", r["source_file"])
for r in table("india_malaria_by_state_2022_2026.csv"):
    if r["state"] == "Tamil Nadu" and r["year"] in YEARS:
        add("Malaria", r["year"], "positive cases", r["positive"], r["deaths"], NCVBDC, "final (no provisional flag)", r["source_file"],
            f"tested {r['tested']}; P. falciparum {r['pf']}")
for r in table("india_je_by_state_2018_2026.csv"):
    if r["state"] == "Tamil Nadu" and r["year"] in YEARS:
        add("Japanese encephalitis", r["year"], "cases", r["cases"], r["deaths"], NCVBDC, "final (no provisional flag)", r["source_file"])

names = {"dengue": "Dengue", "chikungunya": "Chikungunya", "malaria": "Malaria", "japanese_encephalitis": "Japanese encephalitis",
         "leptospirosis": "Leptospirosis", "rabies": "Rabies"}
for r in table("tn_health_dept_disease_by_year.csv"):
    if r["source_file"].endswith("2026_27.pdf") and r["period"] in YEARS:
        measure = "deaths" if r["disease"] == "rabies" else ("laboratory-confirmed cases" if r["disease"] == "chikungunya" else "cases")
        note = "table title says deaths; column header says cases" if r["disease"] == "rabies" else ""
        add(names[r["disease"]], r["period"], measure, r["value"], r["deaths"] or "", TNHD, "as published 2026-27", r["source_file"], note)

for r in table("tn_ihip_communicable_diseases_2023_2026.csv"):
    if r["period"] in ("2023", "2024"):
        add(r["disease"], r["period"], "cases", r["cases"], "", TNHD, "as published 2026-27", r["source_file"])
    elif r["period"].startswith("2025"):
        add(r["disease"], "2025", "cases", r["cases"], "", TNHD, "PARTIAL YEAR (values equal Jan-Mar 2025)", r["source_file"],
            "column labelled 2025 but identical to Jan-Mar 2025 figures in the 2025-26 edition")

for r in table("tn_nhp2022_communicable_diseases_2020_2021.csv"):
    if r["year"] == "2021":
        add(r["disease"].replace("Fever(", "Fever ("), "2021", "cases", r["total_cases"], r["total_deaths"], CBHI,
            r["status"] or "final", r["source_file"], "monthly health condition reports of the State DHS")

fields = ["disease", "year", "measure", "value", "deaths", "geography", "status", "source_org", "source_file", "note"]
with (P / "tn_disease_dataset_2021_2025.csv").open("w", newline="", encoding="utf-8") as handle:
    writer = csv.DictWriter(handle, fieldnames=fields)
    writer.writeheader()
    writer.writerows(sorted(rows, key=lambda r: (r["disease"], r["year"], r["source_org"], r["measure"])))

# Cross-source comparison where two official sources report the same disease and year.
pairs = {}
for r in rows:
    if r["disease"] in ("Dengue", "Malaria", "Japanese encephalitis") or (r["disease"] == "Chikungunya" and "confirmed" in r["measure"]):
        pairs.setdefault((r["disease"], r["year"]), {})[r["source_org"]] = r["value"]
lines = ["disease,year,ncvbdc,tn_health_dept,difference"]
for (disease, year), values in sorted(pairs.items()):
    a, b = values.get(NCVBDC, ""), values.get(TNHD, "")
    diff = int(b) - int(a) if a and b else ""
    lines.append(f"{disease},{year},{a},{b},{diff}")
(P / "tn_cross_source_comparison.csv").write_text("\n".join(lines) + "\n", encoding="utf-8")
print(f"tn_disease_dataset_2021_2025.csv: {len(rows)} rows")
print("\n".join(lines))
