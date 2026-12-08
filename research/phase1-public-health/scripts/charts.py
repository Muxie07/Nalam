"""Draws the report's charts as plain SVG from processed/ CSVs (no plotting library needed).
Run: `python -I research/phase1-public-health/scripts/charts.py`."""
import csv
import pathlib

ROOT = pathlib.Path(__file__).resolve().parent.parent
OUT = ROOT / "report" / "charts"
OUT.mkdir(parents=True, exist_ok=True)
INK, MUTED, BAR, ALT, GRID = "#1f2933", "#52606d", "#2f6f8f", "#c96f2d", "#d9e2ec"


def table(name):
    return list(csv.DictReader((ROOT / "processed" / name).open(encoding="utf-8")))


def bars(path, title, note, labels, series, width=760, height=360, colors=(BAR, ALT), names=None):
    left, right, top, bottom = 70, 20, 56, 70
    plot_w, plot_h = width - left - right, height - top - bottom
    peak = max(v for s in series for v in s if v is not None) or 1
    group = plot_w / len(labels)
    bar_w = group * 0.7 / len(series)
    parts = [f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {width} {height}" font-family="Segoe UI, Arial, sans-serif">',
             f'<rect width="{width}" height="{height}" fill="#ffffff"/>',
             f'<text x="{left}" y="24" font-size="16" font-weight="600" fill="{INK}">{title}</text>',
             f'<text x="{left}" y="42" font-size="11" fill="{MUTED}">{note}</text>']
    for k in range(5):
        value = peak * k / 4
        y = top + plot_h - plot_h * k / 4
        parts.append(f'<line x1="{left}" x2="{width - right}" y1="{y:.1f}" y2="{y:.1f}" stroke="{GRID}"/>')
        parts.append(f'<text x="{left - 6}" y="{y + 4:.1f}" font-size="10" text-anchor="end" fill="{MUTED}">{value:,.0f}</text>')
    for i, label in enumerate(labels):
        x0 = left + group * i + group * 0.15
        for j, s in enumerate(series):
            v = s[i]
            if v is None:
                continue
            h = plot_h * v / peak
            x = x0 + bar_w * j
            parts.append(f'<rect x="{x:.1f}" y="{top + plot_h - h:.1f}" width="{bar_w - 2:.1f}" height="{h:.1f}" fill="{colors[j]}"><title>{label}: {v:,}</title></rect>')
        parts.append(f'<text x="{left + group * i + group / 2:.1f}" y="{top + plot_h + 16}" font-size="10" text-anchor="end" transform="rotate(-35 {left + group * i + group / 2:.1f} {top + plot_h + 16})" fill="{INK}">{label}</text>')
    if names:
        for j, name in enumerate(names):
            parts.append(f'<rect x="{width - 220}" y="{8 + 16 * j}" width="10" height="10" fill="{colors[j]}"/><text x="{width - 205}" y="{17 + 16 * j}" font-size="11" fill="{INK}">{name}</text>')
    parts.append("</svg>")
    (OUT / path).write_text("\n".join(parts), encoding="utf-8")
    print("wrote", path)


# 1. Tamil Nadu dengue cases 2013-2025 (TN DPH 2013-2020; NCVBDC 2021-2025; both give 6,039 for 2021).
dph = {r["year"][:4]: int(r["cases"]) for r in table("tn_dph_dengue_by_year.csv")}
ncv = {r["year"]: int(r["cases"]) for r in table("india_dengue_by_state_2021_2026.csv") if r["state"] == "Tamil Nadu" and r["year"].isdigit()}
years = [str(y) for y in range(2013, 2026)]
values = [ncv.get(y, dph.get(y)) for y in years]
bars("tn_dengue_2013_2025.svg", "Tamil Nadu: reported dengue cases, 2013–2025",
     "Sources: TN DPH&PM (2013–2020), NCVBDC (2021–2025). Reported cases, not prevalence.", years, [values])

# 2. National malaria positives by month, 2024 vs 2021–2023 average (seasonality).
monthly = table("india_malaria_monthly_positive_2024.csv")
months = [r["month"] for r in monthly if r["series"] == "2024"]
bars("india_malaria_monthly_2024.svg", "India: malaria positive cases by month",
     "Source: NCVBDC MMIS country report, Dec 2024. All-India; no Tamil Nadu monthly series is published.",
     months, [[int(r["positive_cases"]) for r in monthly if r["series"] == s] for s in ("2024", "3_year_average_2021_2023")],
     names=["2024", "Average 2021–2023"])

# 3. Tamil Nadu malaria: Chennai versus rest of state, 2010-2021.
mal = table("tn_dph_malaria_by_year.csv")
bars("tn_malaria_chennai_share.svg", "Tamil Nadu malaria cases: Chennai vs rest of state, 2010–2021",
     "Source: TN DPH&PM. Chennai = 70–82% of state cases in 2017–2021.",
     [r["year"][:4] for r in mal],
     [[int(r["chennai_cases"]) for r in mal], [int(r["state_cases"]) - int(r["chennai_cases"]) for r in mal]],
     names=["Chennai", "Rest of Tamil Nadu"])

# 4. Cyclone Fengal special camps, Dec 2024: ARI and fever cases by district.
fen = table("tn_fengal_cyclone_camps_dec_2024_by_district.csv")
bars("tn_fengal_camps_dec2024.svg", "Cyclone Fengal special camps (1–13 Dec 2024): cases seen by district",
     "Source: TN Health Performance Budget 2025-26, Table 4.24. Camp attendance, not population rates.",
     [r["district"] for r in fen], [[int(r["ari_cases"]) for r in fen], [int(r["fever_cases"]) for r in fen]],
     names=["Acute respiratory infection", "Fever"])

# 5. Tamil Nadu chikungunya and JE by year.
chik = {r["year"]: r for r in table("india_chikungunya_by_state_2021_2026.csv") if r["state"] == "Tamil Nadu"}
ys = ["2021", "2022", "2023", "2024", "2025"]
bars("tn_chikungunya_2021_2025.svg", "Tamil Nadu: chikungunya suspected and confirmed cases, 2021–2025",
     "Source: NCVBDC. Most suspected cases are never laboratory confirmed.",
     ys, [[int(chik[y]["suspected"]) for y in ys], [int(chik[y]["confirmed"]) for y in ys]], names=["Suspected", "Confirmed"])

# 6. Tamil Nadu malaria by month (NCVBDC MMIS state pages).
tm = table("tn_malaria_monthly_2020_2026.csv")
series = {y: [int(r["positive_cases"]) if r["positive_cases"] else None for r in tm if r["year"] == y] for y in ("2023", "2024", "2025")}
bars("tn_malaria_monthly_2023_2025.svg", "Tamil Nadu: malaria positive cases by month",
     "Source: NCVBDC monthly malaria reports (Category I state pages). 2023 = Jan–Sep, 2025 = Jan–Oct.",
     months, [series["2023"], series["2024"], series["2025"]], colors=(GRID, BAR, ALT), names=["2023", "2024", "2025"])

# 7. Tamil Nadu malaria by district, 2025 (districts with at least one case).
dm = [r for r in table("tn_malaria_by_district_2024_2025.csv") if r["year"] == "2025" and int(r["total_cases"]) > 0]
dm.sort(key=lambda r: -int(r["total_cases"]))
bars("tn_malaria_districts_2025.svg", "Tamil Nadu malaria cases by district, 2025",
     "Source: NCVBDC Malaria Annual Report 2025, district table. Local vs imported infections.",
     [r["district"] for r in dm], [[int(r["indigenous_cases"]) for r in dm], [int(r["imported_cases"]) for r in dm]],
     names=["Local (indigenous)", "Imported"], width=900)

# 8. Leptospirosis and dengue, Tamil Nadu Health Department tables (IHIP), 2015-2025.
hd = [r for r in table("tn_health_dept_disease_by_year.csv") if r["source_file"].endswith("2026_27.pdf")]
lep = {r["period"]: int(r["value"]) for r in hd if r["disease"] == "leptospirosis" and r["period"].isdigit()}
ys = [str(y) for y in range(2015, 2026)]
bars("tn_leptospirosis_2015_2025.svg", "Tamil Nadu: leptospirosis cases, 2015–2025",
     "Source: TN Health Dept performance budget 2026-27, Table 19 (IHIP portal).", ys, [[lep.get(y) for y in ys]])
