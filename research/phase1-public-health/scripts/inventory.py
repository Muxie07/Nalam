"""Writes the annotated manifest (raw/manifest_annotated.csv), the camp record table and
report/DATA_INVENTORY.md. Run after fetch.py and extract.py:
`python -I research/phase1-public-health/scripts/inventory.py`."""
import csv
import pathlib
import re

ROOT = pathlib.Path(__file__).resolve().parent.parent
RAW, OUT = ROOT / "raw", ROOT / "processed"

# (pattern on saved path) -> (coverage, limitations)
META = [
    (r"ncvbdc/dengue-situation", "India, state-wise dengue cases/deaths 2021-2026 (2026 provisional to 30 Sep)", "State only; no month or district"),
    (r"ncvbdc/chikungunya-situation", "India, state-wise chikungunya suspected/confirmed 2021-2026", "State only; one merged 'Not reported' cell (Nagaland)"),
    (r"ncvbdc/malaria-situation", "India, state-wise malaria tested/positive/Pf/deaths 2022-2026 (to Oct)", "State only"),
    (r"ncvbdc/malaria-monthly-epid", "India, state-wise malaria Jan-Oct 2025 vs 2026", "Cumulative to October only"),
    (r"ncvbdc/je-cases", "India, state-wise JE cases/deaths 2018-2026 (2026 provisional)", "State only"),
    (r"ncvbdc/mmis-(country|india)", "India monthly malaria (country graphs) and district surveillance-decrease lists", "National monthly only"),
    (r"ncvbdc/lf-endemic", "LF endemic districts, all states", "List only, no counts"),
    (r"ncvbdc/dengue-chikungunya-sentinel", "Dengue/chikungunya sentinel surveillance hospitals, all states", "Facility names only"),
    (r"ncvbdc/.*\.snapshot", "Programme web page (links)", "Navigation page"),
    (r"ncvbdc-mmis/mmis-cat", "State monthly malaria pages for one category of states", "TN monthly values extractable only for 2023 (Jan-Sep), 2024, 2025 (Jan-Oct); other years print charts without numbers"),
    (r"ncvbdc-mmis/mmis-country", "India monthly malaria", "National"),
    (r"ncvbdc-annual/malaria-annual-report-202[45]", "Malaria annual report with district tables for all states", "Malaria only; 2025 total row differs from district rows by 3 P. vivax cases (local vs imported)"),
    (r"ncvbdc-annual/", "Malaria annual report (state tables)", "No district table for Tamil Nadu"),
    (r"tn-dph/", "Tamil Nadu DPH&PM disease pages (state, malaria by Chennai/rural/urban)", "Not updated after 2021"),
    (r"tn-dmrhs/", "DM&RHS hospital categories and counts", "Two inconsistent counts on the page; no addresses"),
    (r"tn-policy-notes/hfw_e_pn", "TN Health & FW policy note (programmes, camps, facility counts)", "Narrative; no district disease tables"),
    (r"tn-policy-notes/hfw_e_pb_2025_26", "TN performance budget 2025-26: IHIP disease tables 2015-2025 (Q1), district camp and hospital tables", "2025 figures Jan-Mar only"),
    (r"tn-policy-notes/hfw_e_pb_2026_27", "TN performance budget 2026-27: IHIP disease tables 2020-2026 (to 6 May), camp totals", "'2025' column of IHIP table repeats Jan-Mar 2025 values"),
    (r"tn-policy-notes/hfw_e_pb", "TN performance budget", "Narrative and camp totals"),
    (r"tn-des/", "TN Statistical Handbook chapter (district beds/doctors, vital statistics, vaccine-preventable diseases)", "Not disease surveillance"),
    (r"tn-nhm/national-health-profile-2022", "CBHI National Health Profile 2022 (copy hosted by NHM Tamil Nadu): state communicable disease tables 2020-2021", "State only; 2021 provisional"),
    (r"tn-nhm/rural-health-statistics-2022-23", "Rural Health Statistics 2022-23 (copy hosted by NHM TN)", "Scanned image; no extractable text"),
    (r"tn-nhm/", "NHM Tamil Nadu page or document", "Descriptive pages contain AI-drafting artefacts; no data tables"),
    (r"tn-open-data/|datagovin/", "data.gov.in page shell", "Data only through API with registered key"),
    (r"tbcindia/", "India TB Report / index", "State tables only; no TN district notifications found"),
    (r"hmis/rural-health-statistics-2021-22", "Rural Health Statistics 2021-22: facilities by district (31 Mar 2022)", "Counts only, no locations"),
    (r"hmis/", "HMIS portal page", "Reports need interactive portal use"),
    (r"ayushman-shivir/", "Ayushman Shivir camp portal page", "JavaScript app; no camp records in HTML"),
    (r"(idsp|cbhi)/", "IDSP / CBHI", "Temporarily inaccessible from tested connections"),
]


def describe(path: str):
    for pattern, coverage, limits in META:
        if re.search(pattern, path):
            return coverage, limits
    return "", ""


manifest = list(csv.DictReader((RAW / "manifest.csv").open(encoding="utf-8")))
annotated = []
for row in manifest:
    target = row["path"] or f"{row['source']}/{row['name']}"
    coverage, limits = describe(target)
    status = "downloaded" if row["bytes"] else ("temporarily inaccessible (no connection)" if "Timeout" in row["note"] or "Connect" in row["note"] else f"failed ({row['http_status']})")
    annotated.append({**row, "format": target.rsplit(".", 1)[-1].replace("snapshot", "html").upper(),
                      "coverage": coverage, "access_status": status, "limitations": limits})
fields = list(annotated[0].keys())
with (RAW / "manifest_annotated.csv").open("w", newline="", encoding="utf-8") as handle:
    writer = csv.DictWriter(handle, fieldnames=fields)
    writer.writeheader()
    writer.writerows(annotated)

# Verified camp records (statewide totals), quoted from the cited documents.
camps = [
    ["Mobile Medical Units", "2021-22", 241000, 18400000, "2.41 lakh camps; 1.84 crore beneficiaries", "raw/tn-policy-notes/hfw_e_pb_2026_27.pdf"],
    ["Mobile Medical Units", "2022-23", 257000, 18700000, "2.57 lakh camps; 1.87 crore", "raw/tn-policy-notes/hfw_e_pb_2026_27.pdf"],
    ["Mobile Medical Units", "2023-24", 244000, 19600000, "2.44 lakh camps; 1.96 crore", "raw/tn-policy-notes/hfw_e_pb_2026_27.pdf"],
    ["Mobile Medical Units", "2024-25", 235000, 20300000, "2.35 lakh camps; 2.03 crore", "raw/tn-policy-notes/hfw_e_pb_2026_27.pdf"],
    ["Mobile Medical Units", "2025-26", 229000, 20100000, "2.29 lakh camps; 2.01 crore", "raw/tn-policy-notes/hfw_e_pb_2026_27.pdf"],
    ["Kalaignarin Varumun Kappom Thittam", "2021-22", 1248, 864934, "as on 31.03.2022 (2023-24 policy note later gives 1,260 camps / 9,06,427)", "raw/tn-policy-notes/hfw_e_pb_2022_23.pdf"],
    ["Kalaignarin Varumun Kappom Thittam", "2022-23 (year as stated in the 2023-24 policy note)", 1502, 1479732, "1,502 camps; 14,79,732 persons", "raw/tn-policy-notes/hfw_e_pn_2023_24.pdf"],
    ["Kalaignarin Varumun Kappom Thittam", "2024-25", 1609, 1619607, "district table available", "raw/tn-policy-notes/hfw_e_pb_2025_26.pdf"],
    ["Multi-speciality camps (inaugurated 02.08.2025)", "2025-26 plan", 1256, "", "1,164 rural (3 per block in 388 blocks), 77 urban corporations, 15 Greater Chennai (1 per zone); no dates published", "raw/tn-policy-notes/hfw_e_pb_2026_27.pdf"],
    ["Tribal Mobile Medical Units", "2025-26", 10219, 582000, "5.82 lakh patients", "raw/tn-policy-notes/hfw_e_pn_2026_27.pdf"],
    ["Intensified Diarrhoea Control Fortnight", "16 Jun - 31 Jul 2025", "", 4881000, "48.81 lakh households with under-fives reached", "raw/tn-policy-notes/hfw_e_pn_2026_27.pdf"],
    ["Cyclone Fengal special camps", "1-13 Dec 2024", 7870, 432796, "14 districts; district table available", "raw/tn-policy-notes/hfw_e_pb_2025_26.pdf"],
    ["Sparsh Leprosy Awareness Campaign", "30 Jan - 13 Feb 2026", "", "", "all PHCs; 53 new cases detected", "raw/tn-policy-notes/hfw_e_pn_2026_27.pdf"],
    ["PMSMA antenatal camps", "recurring", "", "", "9th and 24th of every month in government facilities", "raw/tn-policy-notes/hfw_e_pn_2026_27.pdf"],
]
with (OUT / "tn_camp_records.csv").open("w", newline="", encoding="utf-8") as handle:
    writer = csv.writer(handle)
    writer.writerow(["programme", "period", "camps", "beneficiaries", "detail", "source_file"])
    writer.writerows(camps)

# Human-readable inventory.
saved = [r for r in annotated if r["access_status"] == "downloaded"]
total_mb = sum(int(r["bytes"]) for r in saved) / 1048576
lines = ["# Downloaded file inventory", "",
         f"Generated from `raw/manifest_annotated.csv` ({len(saved)} files saved, {total_mb:.0f} MB; {len(annotated) - len(saved)} failed attempts). "
         "Retrieval times (UTC) are in the manifest. `raw/` and `text/` are git-ignored and can be re-created with `scripts/fetch.py`.", "",
         "| File | Format | Size | Coverage | Limitations |", "|---|---|---|---|---|"]
for r in saved:
    size = int(r["bytes"])
    size_s = f"{size / 1048576:.1f} MB" if size > 1048576 else f"{size / 1024:.0f} KB"
    lines.append(f"| [`{r['path']}`]({r['url']}) | {r['format']} | {size_s} | {r['coverage']} | {r['limitations']} |")
lines += ["", "## Failed or inaccessible", "", "| Intended file | Status | URL |", "|---|---|---|"]
for r in annotated:
    if r["access_status"] != "downloaded":
        lines.append(f"| {r['source']}/{r['name']} | {r['access_status']} | {r['url']} |")
(ROOT / "report" / "DATA_INVENTORY.md").write_text("\n".join(lines) + "\n", encoding="utf-8")
print(f"{len(saved)} saved, {len(annotated) - len(saved)} failed; inventory written")
