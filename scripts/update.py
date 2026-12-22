import json
import os
import sys
import tempfile
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from pathlib import Path

from curl_cffi import requests

from scripts.ranking import SOURCES, make_snapshot, parse_brandur, parse_consensus, parse_db_engines


def fetch_page(url, timeout=30):
    verify = os.environ.get("DBRANKING_INSECURE_TLS") != "1"
    response = requests.get(
        url,
        headers={"User-Agent": "DBRanking/1.0 (+https://github.com/hintdesk/dbranking)", "Accept": "text/html"},
        timeout=timeout,
        verify=verify,
    )
    if not 200 <= response.status_code < 300:
        raise ValueError(f"{url}: HTTP {response.status_code}")
    return response.text


def fetch_consensus(url):
    response = requests.get(url, impersonate="chrome", timeout=30)
    if not 200 <= response.status_code < 300:
        raise ValueError(f"{url}: HTTP {response.status_code}")
    return response.text


def load_consensus(fetch_live, fallback):
    try:
        return parse_consensus(fetch_live(SOURCES["consensus"])), "direct"
    except (OSError, ValueError) as error:
        print(f"The Consensus live source failed ({error}); using {fallback}.", file=sys.stderr)
        try:
            return parse_consensus(Path(fallback).read_text(encoding="utf-8")), "file"
        except (OSError, ValueError) as fallback_error:
            raise fallback_error from error


def update(directory="data", now=None, fetch_source=fetch_page, fetch_live=fetch_consensus, consensus_fallback="data/consensus.html"):
    now = now or datetime.now(timezone.utc)
    with ThreadPoolExecutor(max_workers=3) as executor:
        db_task = executor.submit(fetch_source, SOURCES["dbEngines"])
        brandur_task = executor.submit(fetch_source, SOURCES["brandur"])
        consensus_task = executor.submit(load_consensus, fetch_live, consensus_fallback)
        db_html, brandur_html = db_task.result(), brandur_task.result()
        consensus, access = consensus_task.result()
    snapshot = make_snapshot(parse_db_engines(db_html), parse_brandur(brandur_html), consensus, now)
    snapshot["sources"]["consensus"]["access"] = access
    directory = Path(directory)
    directory.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix=".snapshot-", dir=directory) as staging:
        temp = Path(staging) / f'{snapshot["month"]}.json'
        temp.write_text(json.dumps(snapshot, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        os.replace(temp, directory / temp.name)
    return snapshot


if __name__ == "__main__":
    if os.environ.get("DBRANKING_INSECURE_TLS") == "1":
        print("Warning: TLS certificate verification is disabled for DB-Engines and Brandur.", file=sys.stderr)
    result = update(now=datetime.now(timezone.utc))
    print(f'Saved {len(result["rankings"])} databases for {result["month"]}')
