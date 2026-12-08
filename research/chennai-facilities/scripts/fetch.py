"""Downloads the official sources for the Chennai government facility directory into raw/ and
records each attempt in raw/manifest.csv. Run: python -I research/chennai-facilities/scripts/fetch.py
HTML pages are saved as .html.snapshot so formatters never touch them."""
import csv
import datetime
import pathlib
import ssl
import sys
import urllib.request

ROOT = pathlib.Path(__file__).resolve().parent.parent
RAW = ROOT / "raw"
AGENT = "Mozilla/5.0 (research fetch; public health directory)"

SOURCES = [
    ("gcc", "govt-hospital", "https://chennaicorporation.gov.in/gcc/covid-vaccine/govt-hospital/"),
    ("tn-dme", "dme", "https://www.tnhealth.org/tngovin/dme/dme.php"),
    ("chennai-nic", "hospitals", "https://chennai.nic.in/public-utility-category/hospitals/"),
    ("gcc", "UCHC", "https://chennaicorporation.gov.in/UPHC/UCHC.pdf"),
    ("tn-nhm", "nuhm", "https://nhm.tn.gov.in/nuhm-copy/"),
    ("gcc", "UPHC", "https://chennaicorporation.gov.in/UPHC/UPHC.pdf"),
]
extra = [line.split(",", 2) for line in sys.argv[1:]]  # source,name,url


def fetch(source, name, url):
    context = ssl.create_default_context()
    request = urllib.request.Request(url, headers={"User-Agent": AGENT})
    when = datetime.datetime.now(datetime.timezone.utc).isoformat(timespec="seconds")
    try:
        try:
            response = urllib.request.urlopen(request, timeout=60, context=context)
        except ssl.SSLError:
            # Several state portals serve incomplete certificate chains; content is still recorded
            # with the note so the provenance is visible.
            response = urllib.request.urlopen(request, timeout=60, context=ssl._create_unverified_context())
            when += " (certificate not verifiable)"
        body = response.read()
        kind = response.headers.get("Content-Type", "")
        suffix = ".pdf" if "pdf" in kind or url.lower().endswith(".pdf") else ".html.snapshot"
        path = RAW / source / f"{name}{suffix}"
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(body)
        return [source, name, url, when, response.status, len(body), str(path.relative_to(ROOT)), ""]
    except Exception as error:  # every failure is recorded, never hidden
        status = getattr(error, "code", "")
        return [source, name, url, when, status, "", "", f"{type(error).__name__}: {str(error)[:120]}"]


manifest = RAW / "manifest.csv"
rows = list(csv.reader(manifest.open(encoding="utf-8")))[1:] if manifest.exists() else []
done = {row[2] for row in rows if row[5]}
for source, name, url in SOURCES + [tuple(e) for e in extra]:
    if url in done:
        continue
    row = fetch(source, name, url)
    rows = [r for r in rows if r[2] != url] + [row]
    print(row[1], row[4], row[5] or row[7])
with manifest.open("w", newline="", encoding="utf-8") as handle:
    writer = csv.writer(handle)
    writer.writerow(["source", "name", "url", "retrieved_utc", "http_status", "bytes", "path", "note"])
    writer.writerows(rows)
