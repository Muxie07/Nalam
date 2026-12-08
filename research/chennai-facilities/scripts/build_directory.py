"""Builds the Chennai government healthcare facility directory from the official sources.

Run after fetch.py (and geocode.py for coordinates):
    python -I research/chennai-facilities/scripts/build_directory.py
Writes data/chennai_gov_facilities.{csv,json}, data/source_register.csv and report/DATA_QUALITY.md.
Nothing is invented: values a source does not give stay None ("unknown" in the CSV)."""
import csv
import json
import pathlib
import re
import sys

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
from sources import (  # noqa: E402
    CONFLICTS, DISPENSARIES, DME, GCC, HOSPITALS, MATERNITY, SOURCES, UCHCS, UPHC_ZONES,
)

ROOT = pathlib.Path(__file__).resolve().parent.parent
VERIFIED_ON = "2026-11-29"
CATEGORIES = {
    "A": "Major government hospital",
    "B": "Government medical college hospital",
    "C": "Government peripheral hospital",
    "D": "Government maternity hospital",
    "E": "Government children's hospital",
    "F": "Government specialty hospital",
    "G": "Urban Community Health Centre (UCHC)",
    "H": "Urban Primary Health Centre (UPHC)",
    "I": "Other government primary healthcare facility",
    "X": "Central government hospital (restricted eligibility)",
}
# Physical sites shared by a GCC UCHC or maternity unit and a UPHC (same address in S4 and S6).
CO_LOCATED_UPHC = {
    ("UCHC", "4"): 3, ("UCHC", "15"): 8, ("UCHC", "26"): 10, ("UCHC", "49"): 28,
    ("UCHC", "73"): 49, ("UCHC", "198"): 140,
    ("MAT", "58"): 36, ("MAT", "102"): 72, ("MAT", "142"): 109, ("MAT", "156"): 115, ("MAT", "193"): 137,
}


def pincode(address):
    """PIN from 'Ch-57', 'Chennai - 600 030', 'Ch -112' style endings; None if absent."""
    if not address:
        return None
    match = re.search(r"\b(?:Ch(?:ennai)?)\s*[-–—�]?\s*(600\s?\d{3}|0*\d{1,3})\b", address, re.I)
    if not match:
        return None
    digits = match.group(1).replace(" ", "")
    return digits if len(digits) == 6 else "600" + digits.lstrip("0").zfill(3)


def parse_uphcs():
    text = (ROOT / "text" / "UPHC.raw.txt").read_text(encoding="utf-8")
    zones = "|".join(z for _, _, z in UPHC_ZONES)
    rows = []
    for line in text.splitlines():
        line = line.strip()
        match = re.match(r"^(\d{1,3}) (\d{2,3}) (.*)$", line)
        if match and int(match.group(1)) == (rows[-1][0] + 1 if rows else 1):
            rows.append([int(match.group(1)), match.group(2), match.group(3)])
        elif rows and line and not re.search(r"GREATER CHENNAI|MEDICAL SERVICES|URBAN PRIMARY|S\.NO", line) and not re.fullmatch(zones, line):
            rows[-1][2] += " " + line
    if [r[0] for r in rows] != list(range(1, 141)):
        raise SystemExit("UPHC table did not parse into rows 1-140")
    out = []
    for serial, division, text in rows:
        text = re.sub(r"[–—�]", "-", text).strip()
        flags = re.findall(r"\(NCD\)", text)
        tail = re.search(r"[\s,.]+(HP|RD|D)\s*\.?\s*(\(NCD\))?\s*$", text)
        if tail:
            flags.insert(0, tail.group(1))
            text = text[: tail.start()].strip(" ,.")
        text = text.replace("(NCD)", "").strip(" ,.")
        if "UPHC" in text:
            cut = text.index("UPHC") + 4
            name, address = text[:cut].strip(" ,"), text[cut:].strip(" ,")
        else:
            name, _, address = text.partition(",")
            name, address = name.strip(), address.strip()
        if "address (new site)" in name:
            # S6 row 139 reads "Shozhinganallur address (new site)": a name with no address.
            name, address = name.replace(" address (new site)", " UPHC"), ""
        locality = re.sub(r"\bUPHC\b|\bHP\b", "", name).strip(" ,") or None
        zone = next(z for lo, hi, z in UPHC_ZONES if lo <= serial <= hi)
        out.append(dict(serial=serial, division=division.lstrip("0") or "0", name=name, address=address or None,
                        locality=locality, zone=zone, source_flags=flags, source_text=text))
    return out


def base(**fields):
    record = dict(
        facility_id=None, official_name=None, common_name=None, category=None, ownership=None, department=None,
        address=None, locality=None, zone=None, division=None, pincode=None, lat=None, lng=None,
        coordinate_source=None, coordinate_accuracy=None, phone=None, phone_source=None, source_ids=[],
        verification_status="verified_official", ownership_evidence="official_directory", last_verified=VERIFIED_ON,
        services=[], services_source=None, emergency_24x7="unknown", in_gcc=True, access="public",
        site_id=None, aliases=[], flags=[], conflicts=[], notes=[], source_flags=[],
    )
    record.update({k: v for k, v in fields.items() if v is not None})
    return record


def build():
    records = []
    for h in HOSPITALS:
        status = h.get("status") or ("ownership_secondary" if h.get("ownership_evidence") == "news_report" else
                                     "verified_official_multiple" if len(h["sources"]) > 1 else "verified_official")
        ownership = "central_government" if h["category"] == "X" else "state_government"
        records.append(base(
            facility_id=f"TN-{h['key']}", official_name=h["official_name"], common_name=h["common_name"],
            category=h["category"], ownership=ownership, department=h["department"], address=h.get("address"),
            locality=h.get("locality"), pincode=h.get("pincode") or pincode(h.get("address")),
            lat=h.get("lat"), lng=h.get("lng"),
            coordinate_source="S1 (official GCC list)" if h.get("lat") else None,
            coordinate_accuracy="official" if h.get("lat") else None,
            phone=h.get("phone"), phone_source=h.get("phone_source"), source_ids=h["sources"],
            verification_status=status, ownership_evidence=h.get("ownership_evidence", "official_directory"),
            services=h.get("services", []), services_source=h.get("services_source"), in_gcc=h.get("in_gcc", True),
            access=h.get("access", "public"), aliases=h.get("aliases", []), flags=h.get("flags", []),
            conflicts=h.get("conflicts", []), notes=h.get("notes", []),
        ))
    for index, (name, address) in enumerate(DISPENSARIES, 1):
        records.append(base(
            facility_id=f"TN-DME-DISP-{index:02d}", official_name=name, common_name=name, category="I",
            ownership="state_government", department=DME, address=address, pincode=pincode(address),
            source_ids=["S2"], access="restricted: dispensary serving a government office or campus",
            flags=["Staff dispensary; not a public facility. Not recommended to callers.", "No street address in S2; not placed on the map."],
        ))
    uphcs = parse_uphcs()
    for u in uphcs:
        records.append(base(
            facility_id=f"GCC-UPHC-{u['serial']:03d}", official_name=u["name"],
            common_name=f"{u['locality']} UPHC" if u["locality"] and "UPHC" not in u["name"] else u["name"],
            category="H", ownership="municipal", department=GCC, address=u["address"], locality=u["locality"],
            zone=u["zone"], division=u["division"], pincode=pincode(u["address"]), source_ids=["S6", "S5"],
            source_flags=u["source_flags"], site_id=f"GCC-SITE-UPHC-{u['serial']:03d}",
            notes=[f"Row {u['serial']} of S6: {u['source_text']}"],
            flags=(["S6 gives no street address ('new site')."] if "new site" in (u["source_text"] or "") else [])
            + (["S6 notes the centre is presently working at another address."] if "present" in u["source_text"].lower() else []),
        ))
    for kind, rows, category in (("UCHC", UCHCS, "G"), ("MAT", MATERNITY, "D")):
        for zone, division, name, address, phone in rows:
            label = "Urban Community Health Centre" if kind == "UCHC" else "Maternity Hospital / Emergency Obstetric Care Unit"
            co = CO_LOCATED_UPHC.get((kind, division))
            records.append(base(
                facility_id=f"GCC-{kind}-D{division}", official_name=f"GCC {label}, {name}",
                common_name=f"{name} {'UCHC' if kind == 'UCHC' else 'Corporation Maternity Hospital'}",
                category=category, ownership="municipal", department=GCC, address=address, locality=name, zone=zone,
                division=division, pincode=pincode(address), phone=phone, phone_source="S4" if phone else None,
                source_ids=["S4", "S5"], emergency_24x7="yes (S4 title: 24 x 7)",
                services=["24x7 emergency obstetric care"] if kind == "MAT" else [],
                services_source="S4" if kind == "MAT" else None,
                site_id=f"GCC-SITE-UPHC-{co:03d}" if co else f"GCC-SITE-{kind}-D{division}",
                notes=[f"Same address as UPHC row {co} in S6 (co-located)."] if co else [],
            ))
    return records


def apply_geocodes(records):
    cache_file = ROOT / "processed" / "geocodes.json"
    cache = json.loads(cache_file.read_text(encoding="utf-8")) if cache_file.exists() else {}
    by_site = {}
    for record in records:
        if record["lat"] is None and record["facility_id"] in cache:
            hit = cache[record["facility_id"]]
            if hit.get("lat") is not None:
                record.update(lat=hit["lat"], lng=hit["lng"], coordinate_source=f"Geocoded (OpenStreetMap Nominatim): {hit['query']}",
                              coordinate_accuracy=hit["accuracy"])
        if record["site_id"] and record["lat"] is not None:
            by_site.setdefault(record["site_id"], record)
    for record in records:
        site = by_site.get(record["site_id"]) if record["site_id"] else None
        if record["lat"] is None and site:
            record.update(lat=site["lat"], lng=site["lng"], coordinate_source=f"Same site as {site['facility_id']}",
                          coordinate_accuracy=site["coordinate_accuracy"])
    return records


def distance_km(a_lat, a_lng, b_lat, b_lng):
    import math
    p1, p2 = math.radians(a_lat), math.radians(b_lat)
    d = math.sin((p2 - p1) / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(math.radians(b_lng - a_lng) / 2) ** 2
    return 6371 * 2 * math.asin(math.sqrt(d))


def check_zone_consistency(records, limit_km=6.0):
    """Flags geocodes far from the other facilities of the same GCC zone (e.g. a wrong PIN in a source)."""
    import statistics
    zones = {}
    for r in records:
        if r["zone"] and r["lat"] is not None:
            zones.setdefault(r["zone"], []).append(r)
    for zone, rows in zones.items():
        centre = (statistics.median(r["lat"] for r in rows), statistics.median(r["lng"] for r in rows))
        for r in rows:
            far = distance_km(r["lat"], r["lng"], *centre)
            if far > limit_km and r["coordinate_accuracy"] != "official":
                r["flags"].append(f"Geocoded location is {far:.1f} km from the median of {zone} zone facilities; location suspect.")
                r["location_suspect"] = True
    return records


def export(records):
    data = ROOT / "data"
    data.mkdir(exist_ok=True)
    for record in records:
        record["category_label"] = CATEGORIES[record["category"]]
        record["source_urls"] = [SOURCES[s]["url"] for s in record["source_ids"]]
    (data / "chennai_gov_facilities.json").write_text(json.dumps(
        {"generated_on": VERIFIED_ON, "categories": CATEGORIES, "facilities": records}, ensure_ascii=False, indent=1) + "\n",
        encoding="utf-8")
    columns = list(records[0].keys())
    with (data / "chennai_gov_facilities.csv").open("w", newline="", encoding="utf-8") as handle:
        writer = csv.DictWriter(handle, fieldnames=columns)
        writer.writeheader()
        for record in records:
            writer.writerow({k: ("; ".join(map(str, v)) if isinstance(v, list) else ("unknown" if v is None else v))
                             for k, v in record.items()})
    with (data / "source_register.csv").open("w", newline="", encoding="utf-8") as handle:
        writer = csv.writer(handle)
        writer.writerow(["source_id", "title", "publisher", "url", "local_file", "published", "notes"])
        for key, s in SOURCES.items():
            writer.writerow([key, s["title"], s["publisher"], s["url"], s["file"] or "", s["published"] or "undated", s["notes"]])
    with (data / "source_conflicts.csv").open("w", newline="", encoding="utf-8") as handle:
        writer = csv.writer(handle)
        writer.writerow(["topic", "statement_a", "statement_b", "resolution"])
        writer.writerows(CONFLICTS)


def report(records):
    count = lambda pred: sum(1 for r in records if pred(r))  # noqa: E731
    lines = ["# Chennai government healthcare directory: data quality report", "",
             f"Generated {VERIFIED_ON} by `scripts/build_directory.py` from the sources in `data/source_register.csv`.", "",
             "**This directory is not exhaustive.** It contains the facilities that the official sources used here list. "
             "Known gaps are listed below.", "", "## Counts", "", "| Category | Facilities | With coordinates | Recommendable |", "|---|---|---|---|"]
    for key, label in CATEGORIES.items():
        rows = [r for r in records if r["category"] == key]
        lines.append(f"| {key}. {label} | {len(rows)} | {sum(1 for r in rows if r['lat'] is not None)} | "
                     f"{sum(1 for r in rows if recommendable(r))} |")
    lines += ["", f"Total records: {len(records)}; physical sites (co-located services merged): "
              f"{len({r['site_id'] or r['facility_id'] for r in records})}.", "",
              "## Coordinate accuracy", "", "| Accuracy | Records |", "|---|---|"]
    for accuracy in sorted({str(r["coordinate_accuracy"]) for r in records}):
        lines.append(f"| {accuracy if accuracy != 'None' else 'none (not placed)'} | {count(lambda r: str(r['coordinate_accuracy']) == accuracy)} |")
    lines += ["", "- `official`: published by GCC (S1).", "- `facility`: OpenStreetMap feature matching the facility.",
              "- `street`: the street of the address.", "- `locality`: centre of the neighbourhood only; the facility may be up to a few kilometres away.",
              "", "## Missing values", "", f"- No phone number: {count(lambda r: not r['phone'])} of {len(records)}.",
              f"- No PIN code: {count(lambda r: not r['pincode'])}.", f"- No street address: {count(lambda r: not r['address'])}.",
              f"- Emergency (24x7) availability verified: {count(lambda r: r['emergency_24x7'] != 'unknown')} (only the GCC UCHC and maternity lists state it).",
              "", "## Records needing review", ""]
    for r in records:
        if r["verification_status"] in ("needs_review", "ownership_secondary") or (r["flags"] and r["category"] not in ("I",)):
            lines.append(f"- `{r['facility_id']}` {r['official_name']}: {' '.join(r['flags']) or r['verification_status']}")
    lines += ["", "## Conflicting official sources", "", "| Topic | Source A | Source B | Handling |", "|---|---|---|---|"]
    lines += [f"| {a} | {b} | {c} | {d} |" for a, b, c, d in CONFLICTS]
    lines += ["", "## Deduplication", "",
              "- Kilpauk Medical College Hospital and ESI Hospital Ayanavaram each appear twice in S1; merged.",
              "- Hospitals listed in several sources under different spellings (e.g. 'Govt.KGH' and 'Govt Kasturba Hospital for Women') are one record with aliases.",
              f"- {sum(1 for k in CO_LOCATED_UPHC)} GCC UCHC or maternity units share an address with a UPHC; they keep separate records (different services) with a shared `site_id`, and the finder returns one result per site.",
              "", "## Known gaps", "",
              "- 200 Urban Health & Wellness Centres in GCC (S5) have no public list with addresses.",
              "- Two GCC UCHCs reported by NHM (16) are not in the GCC list (14).",
              "- Government hospitals of Indian Medicine (e.g. the Arumbakkam campus) were not added: the official IM&H page could not be reached from this connection.",
              "- Facilities in Tambaram, Avadi and other areas outside the GCC boundary were not searched for systematically; the one found is marked `in_gcc = false`.",
              "- No source gives opening hours, bed counts or specialties for most hospitals; those fields are left empty rather than guessed.",
              "- Sources are undated except S7; a facility may have moved, closed or been renamed since publication.", ""]
    (ROOT / "report" / "DATA_QUALITY.md").write_text("\n".join(lines), encoding="utf-8")


def recommendable(record):
    """Facilities the voice agent may name: public access, verified ownership, and a location."""
    return (record["access"] == "public" and record["lat"] is not None and not record.get("location_suspect")
            and record["verification_status"] in ("verified_official", "verified_official_multiple"))


if __name__ == "__main__":
    all_records = check_zone_consistency(apply_geocodes(build()))
    for r in all_records:
        r.setdefault("location_suspect", False)
    for r in all_records:
        r["recommendable"] = recommendable(r)
    export(all_records)
    report(all_records)
    print(f"{len(all_records)} records; recommendable {sum(r['recommendable'] for r in all_records)}")
