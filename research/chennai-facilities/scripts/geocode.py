"""Geocodes directory records that have no official coordinates, with OpenStreetMap Nominatim
(free; at most one request per second per its usage policy). Results are cached in
processed/geocodes.json with the query and an accuracy level, and only accepted inside Chennai.
Run: python -I research/chennai-facilities/scripts/geocode.py"""
import json
import pathlib
import re
import sys
import time
import urllib.parse
import urllib.request

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
from build_directory import ROOT, build  # noqa: E402

CACHE = ROOT / "processed" / "geocodes.json"
AGENT = "NALAM-directory-research/1.0"
# Chennai metropolitan bounding box; anything outside is rejected.
BOX = (12.75, 13.35, 79.95, 80.36)
FACILITY_TYPES = {"hospital", "clinic", "doctors", "healthcare", "health_post", "dispensary"}


def search(query):
    params = urllib.parse.urlencode({"q": query, "format": "jsonv2", "countrycodes": "in", "limit": 3,
                                     "viewbox": "79.95,13.35,80.36,12.75", "bounded": 1})
    request = urllib.request.Request(f"https://nominatim.openstreetmap.org/search?{params}", headers={"User-Agent": AGENT})
    time.sleep(1.1)
    return json.load(urllib.request.urlopen(request, timeout=30))


def clean(address):
    address = re.sub(r"\(.*?\)", "", address or "")
    address = re.sub(r"\b(No\.?|BNo\.?|Old No\.?)\s*[\d/A-Za-z]*,?", "", address)
    address = re.sub(r"\bCh(ennai)?\s*[-–]?\s*\d{1,3}\b\.?", "Chennai", address, flags=re.I)
    return re.sub(r"\s+", " ", address).strip(" ,.")


def geocode(record):
    tries = []
    if record["address"]:
        tries.append((f"{clean(record['address'])}, Chennai", None))
    if record["locality"]:
        tries.append((f"{record['locality']}, Chennai" + (f" {record['pincode']}" if record["pincode"] else ""), "locality"))
        tries.append((f"{record['locality']}, Chennai", "locality"))
    for query, forced in tries:
        try:
            results = search(query)
        except Exception as error:  # recorded, never hidden
            return {"query": query, "lat": None, "error": type(error).__name__}
        for hit in results:
            lat, lng = float(hit["lat"]), float(hit["lon"])
            if not (BOX[0] <= lat <= BOX[1] and BOX[2] <= lng <= BOX[3]):
                continue
            kind = hit.get("type", "")
            accuracy = forced or ("facility" if kind in FACILITY_TYPES else
                                  "street" if hit.get("addresstype") in ("road", "house", "building", "amenity") else "locality")
            return {"query": query, "lat": round(lat, 6), "lng": round(lng, 6), "accuracy": accuracy,
                    "osm": f"{hit.get('osm_type')}/{hit.get('osm_id')}", "display_name": hit.get("display_name")}
    return {"query": tries[-1][0] if tries else None, "lat": None, "error": "no result inside Chennai"}


def second_pass(record):
    """For spelling variants Nominatim lacks: each place-like part of the address, then the PIN."""
    parts = [p.strip(" .") for p in re.split(r"[,(]", record["address"] or "")]
    places = [p for p in reversed(parts) if len(p) > 3 and not re.search(r"\d|^Ch|street|st$|road|salai|lane|near|opp", p, re.I)]
    for place in places:
        try:
            for hit in search(f"{place}, Chennai"):
                lat, lng = float(hit["lat"]), float(hit["lon"])
                if BOX[0] <= lat <= BOX[1] and BOX[2] <= lng <= BOX[3]:
                    return {"query": f"{place}, Chennai", "lat": round(lat, 6), "lng": round(lng, 6), "accuracy": "locality",
                            "osm": f"{hit.get('osm_type')}/{hit.get('osm_id')}", "display_name": hit.get("display_name")}
        except Exception:
            break
    if record["pincode"]:
        params = urllib.parse.urlencode({"postalcode": record["pincode"], "country": "India", "format": "jsonv2", "limit": 1})
        time.sleep(1.1)
        hits = json.load(urllib.request.urlopen(urllib.request.Request(
            f"https://nominatim.openstreetmap.org/search?{params}", headers={"User-Agent": AGENT}), timeout=30))
        for hit in hits:
            lat, lng = float(hit["lat"]), float(hit["lon"])
            if BOX[0] <= lat <= BOX[1] and BOX[2] <= lng <= BOX[3]:
                return {"query": f"PIN {record['pincode']}", "lat": round(lat, 6), "lng": round(lng, 6), "accuracy": "postcode",
                        "osm": f"{hit.get('osm_type')}/{hit.get('osm_id')}", "display_name": hit.get("display_name")}
    return None


cache = json.loads(CACHE.read_text(encoding="utf-8")) if CACHE.exists() else {}
todo = [r for r in build() if r["lat"] is None and r["access"] == "public" and (r["address"] or r["locality"])
        and r["facility_id"] not in cache]
for index, record in enumerate(todo, 1):
    cache[record["facility_id"]] = geocode(record)
    if index % 10 == 0:
        CACHE.write_text(json.dumps(cache, ensure_ascii=False, indent=1), encoding="utf-8")
        print(index, "of", len(todo))
for record in build():
    entry = cache.get(record["facility_id"])
    if entry and entry.get("lat") is None and not entry.get("second_pass"):
        found = second_pass(record)
        cache[record["facility_id"]] = found or {**entry, "second_pass": True}
CACHE.parent.mkdir(exist_ok=True)
CACHE.write_text(json.dumps(cache, ensure_ascii=False, indent=1), encoding="utf-8")
found = [v for v in cache.values() if v.get("lat") is not None]
print(f"geocoded {len(found)} of {len(cache)}; by accuracy:",
      {a: sum(1 for v in found if v["accuracy"] == a) for a in ("facility", "street", "locality")})
