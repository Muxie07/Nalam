"""Downloads official public files (web pages are saved as *.html.snapshot so the
project's Prettier check does not try to format government HTML) listed in sources.json into raw/<source>/ and appends
every attempt (success or failure) to raw/manifest.csv.

Reproducible: run `python -I research/phase1-public-health/scripts/fetch.py <sources.json>`.
No login, API key, form, captcha or access control is used or bypassed.
"""
import csv
import datetime
import hashlib
import json
import pathlib
import sys
import time

import requests

ROOT = pathlib.Path(__file__).resolve().parent.parent
RAW = ROOT / "raw"
MANIFEST = RAW / "manifest.csv"
FIELDS = ["retrieved_utc", "source", "name", "url", "http_status", "content_type", "bytes", "sha256", "path", "note"]
HEADERS = {"User-Agent": "Mozilla/5.0 (research download; NALAM public-health study)"}


def fetch(entry: dict) -> dict:
    folder = RAW / entry["source"]
    folder.mkdir(parents=True, exist_ok=True)
    row = {key: "" for key in FIELDS}
    row.update(source=entry["source"], name=entry["name"], url=entry["url"],
               retrieved_utc=datetime.datetime.now(datetime.timezone.utc).isoformat(timespec="seconds"))
    try:
        reply = requests.get(entry["url"], headers=HEADERS, timeout=120, allow_redirects=True)
        row["http_status"] = reply.status_code
        row["content_type"] = reply.headers.get("content-type", "")
        if reply.status_code == 200 and reply.content:
            path = folder / entry["name"]
            path.write_bytes(reply.content)
            row["bytes"] = len(reply.content)
            row["sha256"] = hashlib.sha256(reply.content).hexdigest()
            row["path"] = str(path.relative_to(ROOT)).replace("\\", "/")
            if reply.url != entry["url"]:
                row["note"] = f"redirected to {reply.url}"
        else:
            row["note"] = "not saved"
    except requests.RequestException as error:
        row["note"] = f"{type(error).__name__}: {str(error)[:160]}"
    return row


def main() -> None:
    entries = json.loads(pathlib.Path(sys.argv[1]).read_text(encoding="utf-8"))
    new_file = not MANIFEST.exists()
    RAW.mkdir(parents=True, exist_ok=True)
    with MANIFEST.open("a", newline="", encoding="utf-8") as handle:
        writer = csv.DictWriter(handle, fieldnames=FIELDS)
        if new_file:
            writer.writeheader()
        for entry in entries:
            row = fetch(entry)
            writer.writerow(row)
            handle.flush()
            print(f"{row['http_status'] or 'ERR':>4} {row['bytes'] or '-':>10} {entry['source']}/{entry['name']} {row['note']}")
            time.sleep(1)  # be gentle with government servers


if __name__ == "__main__":
    main()
