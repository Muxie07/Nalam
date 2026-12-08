"""Turns the downloaded official files in raw/ into tidy CSVs in processed/.

Reproducible: `python -I research/phase1-public-health/scripts/extract.py` (needs `pdftotext`).
Only values printed in the source documents are written; nothing is interpolated or estimated.
Every output row keeps a `source_file` column.
"""
import csv
import html
import pathlib
import re
import subprocess

ROOT = pathlib.Path(__file__).resolve().parent.parent
RAW = ROOT / "raw"
OUT = ROOT / "processed"
OUT.mkdir(exist_ok=True)
NUM = re.compile(r"^-?\d[\d,]*$")


def pdf_raw(path: pathlib.Path) -> list[str]:
    text = subprocess.run(["pdftotext", "-raw", str(path), "-"], capture_output=True, text=True,
                          encoding="utf-8", errors="replace", check=True).stdout
    return text.splitlines()


def write(name: str, header: list[str], rows: list[list]) -> None:
    with (OUT / name).open("w", newline="", encoding="utf-8") as handle:
        writer = csv.writer(handle)
        writer.writerow(header)
        writer.writerows(rows)
    print(f"{name}: {len(rows)} rows")


def state_rows(lines: list[str], values: int):
    """Rows like '23 Tamil Nadu 6039 8 6430 8 ...' with exactly `values` trailing numbers.

    Long state names wrap onto separate lines above a numbers-only line; those name lines are
    joined back. Header words are never taken as names.
    """
    header_words = {"cases", "confirmed", "suspected", "deaths", "tested", "positive", "pf", "sn",
                    "sl.", "no", "no.", "state", "states/uts", "name", "national", "malaria", "dengue",
                    "chikungunya", "situation", "page", "centre", "center"}
    pending: list[str] = []
    for line in lines:
        # "Not reported" stands for one missing year (two values); kept as blanks, never as zero.
        tokens = line.replace("Not reported", "NR NR").split()
        if tokens and all(NUM.match(n) or n == "NR" for n in tokens) and len(tokens) == values and pending:
            yield " ".join(pending).replace("CS-TSR ", ""), [None if n == "NR" else int(n.replace(",", "")) for n in tokens]
            pending = []
            continue
        words = [w for w in tokens if not w.isdigit()]
        if words and not any(c.isdigit() for c in line) and not set(w.lower() for w in words) & header_words:
            pending = (pending + [" ".join(words)])[-3:]
        if len(tokens) < values + 1:
            continue
        pending = []
        # Most rows start with a serial number; a few territories are printed without one.
        first = 1 if tokens[0].isdigit() else 0
        numbers = tokens[-values:]
        name = " ".join(tokens[first:-values])
        total_row = name.strip().lower() in {"total", "grand total", "india"}
        if all(NUM.match(n) or n == "NR" for n in numbers) and name and not total_row and not any(c.isdigit() for c in name):
            yield name, [None if n == "NR" else int(n.replace(",", "")) for n in numbers]


def html_rows(path: pathlib.Path) -> list[list[str]]:
    text = path.read_text(encoding="utf-8", errors="ignore")
    rows = []
    for row in re.findall(r"<tr[^>]*>(.*?)</tr>", text, re.S):
        cells = [html.unescape(re.sub(r"\s+", " ", re.sub("<[^>]+>", "", c))).replace("\xa0", " ").strip()
                 for c in re.findall(r"<t[dh][^>]*>(.*?)</t[dh]>", row, re.S)]
        rows.append(cells)
    return rows


# 1. NCVBDC dengue, state-wise cases and deaths 2021-2026 (2026 provisional to 30 Sep).
src = "raw/ncvbdc/dengue-situation-india.pdf"
years = ["2021", "2022", "2023", "2024", "2025", "2026_prov_to_30_Sep"]
rows = []
for name, n in state_rows(pdf_raw(ROOT / src), 12):
    for i, year in enumerate(years):
        rows.append([name, year, n[2 * i], n[2 * i + 1], src])
write("india_dengue_by_state_2021_2026.csv", ["state", "year", "cases", "deaths", "source_file"], rows)

# 2. NCVBDC chikungunya, suspected and confirmed 2021-2026.
src = "raw/ncvbdc/chikungunya-situation-india.pdf"
rows = []
for name, n in state_rows(pdf_raw(ROOT / src), 12):
    for i, year in enumerate(["2021", "2022", "2023", "2024", "2025", "2026_partial"]):
        rows.append([name, year, n[2 * i], n[2 * i + 1], src])
# Nagaland prints one merged "Not reported" cell over 2021-2022 followed by 8 values. The column
# totals in the same PDF only reconcile with 2023=72/1, 2024=6/1, 2025=0/0, 2026=35/0.
rows += [["Nagaland", y, s, c, src] for y, s, c in
         (("2021", None, None), ("2022", None, None), ("2023", 72, 1), ("2024", 6, 1), ("2025", 0, 0), ("2026_partial", 35, 0))]
write("india_chikungunya_by_state_2021_2026.csv", ["state", "year", "suspected", "confirmed", "source_file"], rows)

# 3. NCVBDC malaria situation 2022-2026: tested, positive, Pf, deaths.
src = "raw/ncvbdc/malaria-situation-india-from-2022.pdf"
rows = []
for name, n in state_rows(pdf_raw(ROOT / src), 20):
    for i, year in enumerate(["2022", "2023", "2024", "2025", "2026_to_Oct"]):
        rows.append([name, year, *n[4 * i: 4 * i + 4], src])
write("india_malaria_by_state_2022_2026.csv", ["state", "year", "tested", "positive", "pf", "deaths", "source_file"], rows)

# 4. NCVBDC Japanese Encephalitis 2018-2026 (HTML table).
src = "raw/ncvbdc/je-cases-deaths-statewise.html.snapshot"
je_years = ["2018", "2019", "2020", "2021", "2022", "2023", "2024", "2025", "2026_prov_to_31_Oct"]
rows = []
for cells in html_rows(ROOT / src):
    values = [c.replace(" ", "") for c in cells[2:]]
    if len(cells) == 20 and cells[0].strip().isdigit() and all(v.isdigit() for v in values):
        for i, year in enumerate(je_years):
            rows.append([cells[1], year, int(values[2 * i]), int(values[2 * i + 1]), src])
write("india_je_by_state_2018_2026.csv", ["state", "year", "cases", "deaths", "source_file"], rows)

# 5. National monthly malaria positives (seasonality) from the MMIS December 2024 country report.
src = "raw/ncvbdc/mmis-country-dec-2024.pdf"
months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]
rows = []
seen = set()
for line in pdf_raw(ROOT / src):
    for label, series in (("TPC Current Year", "2024"), ("TPC 3 Year Average", "3_year_average_2021_2023")):
        # The first occurrence is the all-India graph; later ones are state-category groups.
        if line.startswith(label) and label not in seen:
            seen.add(label)
            for month, value in zip(months, line[len(label):].split()):
                rows.append(["India", series, month, int(value), src])
write("india_malaria_monthly_positive_2024.csv", ["geography", "series", "month", "positive_cases", "source_file"], rows)

# 6. Tamil Nadu DPH&PM state tables: dengue 2013-2021, JE 2012-2021, malaria (year rows only).
for disease, file in (("dengue", "dph-dengue.html.snapshot"), ("japanese_encephalitis", "dph-je.html.snapshot"), ("malaria", "dph-malaria.html.snapshot")):
    src = f"raw/tn-dph/{file}"
    rows = []
    for cells in html_rows(ROOT / src):
        if cells and re.match(r"^(19|20)\d\d", cells[0]) and len(cells) >= 2:
            rows.append([disease, cells[0], *cells[1:], src])
    width = max((len(r) for r in rows), default=0)
    names = {"dengue": ["cases", "deaths"], "japanese_encephalitis": ["cases", "deaths"],
             "malaria": ["state_cases", "rural_cases", "chennai_cases", "chennai_pct", "other_urban_cases", "other_urban_pct"]}[disease]
    header = ["disease", "year"] + names[: width - 3] + ["source_file"]
    write(f"tn_dph_{disease}_by_year.csv", header, [r[:-1] + [""] * (width - len(r)) + [r[-1]] for r in rows])

# 7. Rural Health Statistics 2021-22: Tamil Nadu functional facilities by district (as on 31 Mar 2022).
src = "raw/hmis/rural-health-statistics-2021-22.pdf"
layout = subprocess.run(["pdftotext", "-layout", str(ROOT / src), "-"], capture_output=True, text=True,
                        encoding="utf-8", errors="replace", check=True).stdout.splitlines()
start = next(i for i, l in enumerate(layout) if re.match(r"^23 Tamil Nadu\s+Ariyalur", l))
rows = []
for line in layout[start:start + 120]:
    if "Total Districts" in line or line.startswith("24 Telangana"):
        break
    match = re.match(r"^(?:23 Tamil Nadu)?\s+([A-Z][A-Za-z .]+?)\s{2,}(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s*$", line)
    if match:
        rows.append([match.group(1).strip(), *map(int, match.groups()[1:]), src])
write("tn_rhs_2022_facilities_by_district.csv",
      ["district", "sub_centres", "phcs", "chcs", "sub_divisional_hospitals", "district_hospitals", "source_file"], rows)

# 8. TN performance budget 2025-26: Varumun Kappom camps 2024-25 and Cyclone Fengal camps Dec 2024.
src = "raw/tn-policy-notes/hfw_e_pb_2025_26.pdf"
layout = subprocess.run(["pdftotext", "-layout", str(ROOT / src), "-"], capture_output=True, text=True,
                        encoding="utf-8", errors="replace", check=True).stdout.splitlines()


def district_table(title: str, columns: int) -> list[list]:
    start = next(i for i, l in enumerate(layout) if title in l)
    found = []
    for line in layout[start + 1:start + 160]:
        match = re.match(r"^\s*(\d{1,2})\s+([A-Z][A-Za-z .]+?)\s+([\d,\s]+)$", line)
        if match:
            numbers = [int(n.replace(",", "")) for n in match.group(3).split()]
            if len(numbers) == columns:
                found.append([match.group(2).strip(), *numbers, src])
            elif 0 < len(numbers) < columns:
                # A district with no activity prints fewer columns (e.g. Chennai: target 15, held 0).
                found.append([match.group(2).strip(), *numbers, *[None] * (columns - len(numbers)), src])
        if len(found) >= 38:
            break
    return found


write("tn_varumun_kappom_camps_2024_25_by_district.csv",
      ["district", "target_camps", "camps_held", "beneficiaries", "lab_investigations", "source_file"],
      district_table("Table 4.23", 4))
write("tn_fengal_cyclone_camps_dec_2024_by_district.csv",
      ["district", "camps", "beneficiaries", "fever_cases", "ari_cases", "add_cases", "other_cases", "source_file"],
      district_table("Table 4.24", 6))

# 9. District lists (no counts): LF endemic districts and MMIS 'decrease in surveillance' districts.
src = "raw/ncvbdc/lf-endemic-districts.pdf"
rows = [[m.group(1).strip(), src] for line in pdf_raw(ROOT / src)
        if (m := re.match(r"^\d+\s+Tamil Nadu\s+(.+)$", line))]
write("tn_lymphatic_filariasis_endemic_districts.csv", ["district", "source_file"], rows)


# 10. Reconciliation of district tables against the totals printed in the source.
checks = {
    "tn_varumun_kappom_camps_2024_25_by_district.csv": {"camps_held": 1609, "beneficiaries": 1619607, "lab_investigations": 701100},
    "tn_fengal_cyclone_camps_dec_2024_by_district.csv": {"camps": 7870, "beneficiaries": 432796, "fever_cases": 3914, "ari_cases": 40898, "add_cases": 412, "other_cases": 99232},
    "tn_rhs_2022_facilities_by_district.csv": {"sub_centres": 8713, "phcs": 1886, "chcs": 400, "sub_divisional_hospitals": 282, "district_hospitals": 20},
}
lines = []
for name, expected in checks.items():
    table = list(csv.DictReader((OUT / name).open(encoding="utf-8")))
    for column, total in expected.items():
        got = sum(int(r[column]) for r in table if r[column])
        lines.append(f"{name} {column}: sum {got} vs printed total {total} -> {'OK' if got == total else 'MISMATCH'}")
report = "\n".join(lines) + "\n"
(OUT / "QA_district_totals.txt").write_text(report, encoding="utf-8")
print(report, end="")


# 11. Tamil Nadu monthly malaria (NCVBDC MMIS state pages). Dec reports = full year; Oct = Jan-Oct.
mmis_sections = {
    "raw/ncvbdc-mmis/mmis-cat2-dec-2020.pdf": "2020", "raw/ncvbdc-mmis/mmis-cat2-dec-2021.pdf": "2021",
    "raw/ncvbdc-mmis/mmis-cat1-dec-2022.pdf": "2022", "raw/ncvbdc-mmis/mmis-cat1-oct-2023.pdf": "2023",
    "raw/ncvbdc-mmis/mmis-cat1-dec-2024.pdf": "2024", "raw/ncvbdc-mmis/mmis-cat1-oct-2025.pdf": "2025",
    "raw/ncvbdc-mmis/mmis-cat1-oct-2026.pdf": "2026",
}
rows = []
for src, year in mmis_sections.items():
    lines = pdf_raw(ROOT / src)
    start = next(i for i, l in enumerate(lines) if re.search(r"TREND OF (BSE|TESTED) IN TAMIL ?NADU", l, re.I))
    # Only Tamil Nadu's own pages: stop at the next state's first graph.
    end = next((i for i in range(start + 1, len(lines)) if lines[i].startswith("GRAPH 1:")), len(lines))
    wanted = {"BSE Current Year": "blood_slides_examined", "Tested Current Year": "blood_slides_examined",
              "TPC Current Year": "positive_cases", "Positive Current Year": "positive_cases"}
    found = {}
    for line in lines[start:end]:
        for label, column in wanted.items():
            values = line[len(label):].split()
            # Some reports print only the chart legend (no values); accept numeric rows only.
            if line.startswith(label) and column not in found and values and all(v.isdigit() for v in values):
                found[column] = values
    for i, month in enumerate(months):
        values = {c: (v[i] if i < len(v) else "") for c, v in found.items()}
        rows.append(["Tamil Nadu", year, month, values.get("blood_slides_examined", ""), values.get("positive_cases", ""), src])
write("tn_malaria_monthly_2020_2026.csv", ["state", "year", "month", "blood_slides_examined", "positive_cases", "source_file"], rows)

# 12. Tamil Nadu district malaria, NCVBDC annual reports 2024 and 2025 (district tables).
rows = []
for year, prefix, unit in (("2024", 7, "thousands"), ("2025", 9, "persons")):
    src = f"raw/ncvbdc-annual/malaria-annual-report-{year}.pdf"
    for line in pdf_raw(ROOT / src):
        # District names start with a letter; this skips a state summary row ("30 Tamil Nadu 0 1 1 ...").
        match = re.match(r"^\d+ Tamil Nadu ([A-Z][A-Za-z .#]+?) ([\d. ]+)$", line)
        if not match or match.group(1).startswith("Total"):
            continue
        n = [float(x) for x in match.group(2).split()]
        head = n[:-9]
        group = (len(head) - prefix) // 3
        if (len(head) - prefix) % 3:
            raise ValueError(f"unexpected column count in {year}: {line}")
        # head = population, sample columns, then indigenous / imported / total case groups.
        rows.append([year, match.group(1).replace(" Mc#", ""), n[0], unit, int(head[prefix - 1]),
                     int(head[prefix + group - 1]), int(head[prefix + 2 * group - 1]), int(head[-1]),
                     n[-9], n[-8], n[-7], int(n[-2] + n[-1]), src])
write("tn_malaria_by_district_2024_2025.csv",
      ["year", "district", "population", "population_unit", "total_tested", "indigenous_cases", "imported_cases",
       "total_cases", "pf_percent", "aber", "api", "deaths", "source_file"], rows)

# 13. Tamil Nadu Health Department annual disease tables (source stated in the documents: IHIP portal).
def year_table(lines, title, stop="Table"):
    start = next(i for i, l in enumerate(lines) if l.startswith(title))
    out = []
    for line in lines[start + 1:start + 40]:
        if line.startswith(stop) and out:
            break
        m = re.match(r"^(?:\d+\.?\s+)?((?:19|20)\d\d(?:\s*\([^)]*\))?)\s+([\d,]+)(?:\s+([\d,]+))?\s*$", line)
        if m:
            out.append([m.group(1).strip(), int(m.group(2).replace(",", "")),
                        int(m.group(3).replace(",", "")) if m.group(3) else None])
    return out

rows = []
pb27, pb26 = "raw/tn-policy-notes/hfw_e_pb_2026_27.pdf", "raw/tn-policy-notes/hfw_e_pb_2025_26.pdf"
l27, l26 = pdf_raw(ROOT / pb27), pdf_raw(ROOT / pb26)
for disease, lines, title, src, measure in (
    ("dengue", l27, "Table 15: Dengue", pb27, "cases"), ("chikungunya", l27, "Table 16: Chikungunya", pb27, "cases"),
    ("malaria", l27, "Table 17: Malaria", pb27, "cases"), ("japanese_encephalitis", l27, "Table 18: Japanese", pb27, "cases"),
    ("leptospirosis", l27, "Table 19: Leptospirosis", pb27, "cases"), ("rabies", l27, "Table 20: Rabies", pb27, "deaths (table title says deaths; column header says cases)"),
    ("dengue", l26, "Table 4.25: Dengue", pb26, "cases"), ("leptospirosis", l26, "Table 4.29: Leptospirosis", pb26, "cases"),
    ("rabies", l26, "Table 4.30: Rabies", pb26, "cases"),
):
    for period, value, deaths in year_table(lines, title):
        rows.append([disease, period, value, deaths, measure, src])
write("tn_health_dept_disease_by_year.csv", ["disease", "period", "value", "deaths", "measure", "source_file"], rows)

# IHIP communicable disease table (2023, 2024, 2025, 2026 to May) from the 2026-27 performance budget.
start = next(i for i, l in enumerate(l27) if l.startswith("Table 21: IHIP portal performance"))
block = " ".join(l27[start:start + 45])
block = block[: block.find("Training")].replace("COVID 19", "COVID-19")
rows = []
# Names may contain digits (AH1N1, COVID-19); a row is a serial, a name, then exactly four counts.
for m in re.finditer(r"(\d+)\.\s+([A-Za-z][A-Za-z0-9 ()./,-]+?)\s+([\d,]+)\s+([\d,]+)\s+([\d,]+)\s+([\d,]+)(?=\s+\d+\.|\s*$)", block):
    name = re.sub(r"\s+", " ", m.group(2)).strip().rstrip(",")
    for period, value in zip(["2023", "2024", "2025 (column labelled 2025; values equal Jan-Mar 2025 in the 2025-26 edition)", "2026 (to May)"], m.groups()[2:]):
        rows.append([name, period, int(value.replace(",", "")), pb27])
write("tn_ihip_communicable_diseases_2023_2026.csv", ["disease", "period", "cases", "source_file"], rows)

# 14. Reconciliation of the new tables.
lines = []
district_rows = list(csv.DictReader((OUT / "tn_malaria_by_district_2024_2025.csv").open(encoding="utf-8")))
# Printed Tamil Nadu total rows: (districts, indigenous, imported, total).
for year, (count, indigenous, imported, total) in (("2024", (38, 139, 208, 347)), ("2025", (38, 189, 135, 324))):
    table_rows = [r for r in district_rows if r["year"] == year]
    for column, expected in (("indigenous_cases", indigenous), ("imported_cases", imported), ("total_cases", total)):
        got = sum(int(r[column]) for r in table_rows)
        lines.append(f"district malaria {year} {column}: sum {got} vs total row {expected} -> {'OK' if got == expected else 'MISMATCH'}")
    lines.append(f"district malaria {year}: {len(table_rows)} districts (expected {count}) -> {'OK' if len(table_rows) == count else 'MISMATCH'}")
lines.append("note: 2025 local/imported mismatch is in the source: every district row is internally consistent and"
             " district P. vivax columns sum to 142 local / 76 imported, while the printed total row shows 139 / 79."
             " Total cases agree (324). Treat the 2025 local/imported split as +/-3 uncertain.")
monthly = list(csv.DictReader((OUT / "tn_malaria_monthly_2020_2026.csv").open(encoding="utf-8")))
for year in ("2020", "2021", "2022", "2023", "2024", "2025", "2026"):
    got = sum(int(r["positive_cases"]) for r in monthly if r["year"] == year and r["positive_cases"])
    lines.append(f"monthly malaria {year}: months sum to {got}")
report = "\n".join(lines) + "\n"
(OUT / "QA_new_tables.txt").write_text(report, encoding="utf-8")
print(report, end="")


# 15. National Health Profile 2022 (CBHI; copy hosted by NHM Tamil Nadu): Tamil Nadu rows of the
# section 3.1 state tables (cases and deaths by sex, 2020 and 2021). Source: monthly health
# condition reports from State/UT Directorates of Health Services.
src = "raw/tn-nhm/national-health-profile-2022.pdf"
lines = pdf_raw(ROOT / src)
rows, title, flags = [], None, ""
for i, line in enumerate(lines):
    head = re.match(r"^3\.1\.\d+ \([AB]\): State/UT wise Cases and Deaths due to (.+?) in India, (\d{4})(.*)$", line)
    if head:
        title, year = head.group(1).strip(), head.group(2)
        flags = (head.group(3) + " " + lines[i + 1]).lower()
        continue
    if title and re.match(r"^\d+ Tamil ?nadu\b", line, re.I):
        # The row is "<serial> Tamilnadu <6 numbers>" (sometimes spelled "Tamil Nadu").
        name_words = 1 if line.split()[1].lower() == "tamilnadu" else 2
        values = [int(n) for n in line.split()[1 + name_words:] if n.isdigit()]
        if len(values) == 6:
            rows.append([title, year, "provisional" if "provisional" in flags else "", *values, src])
        title = None
write("tn_nhp2022_communicable_diseases_2020_2021.csv",
      ["disease", "year", "status", "male_cases", "male_deaths", "female_cases", "female_deaths", "total_cases", "total_deaths", "source_file"], rows)
