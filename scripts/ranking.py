import re
from datetime import datetime, timezone

from bs4 import BeautifulSoup


SOURCES = {
    "dbEngines": "https://db-engines.com/en/ranking",
    "brandur": "https://db-rankings.brandur.org/",
    "consensus": "https://theconsensus.dev/databases.html",
}

ALIASES = {
    "postgres": "postgresql",
    "sql server": "microsoft sql server",
    "cassandra": "apache cassandra",
    "dynamodb": "amazon dynamodb",
    "bigquery": "google bigquery",
    "firestore": "google cloud firestore",
    "spanner": "google cloud spanner",
    "redshift": "amazon redshift",
    "oracle database": "oracle",
    "cosmos db": "microsoft azure cosmos db",
    "hbase": "apache hbase",
    "bigtable": "google cloud bigtable",
    "druid": "apache druid",
    "pinot": "apache pinot",
    "doris": "apache doris",
}


def clean(value):
    return re.sub(r"\s+", " ", value).strip()


def text(node):
    return node.get_text() if node else ""


def without_info(node):
    if not node:
        return ""
    return "".join(
        str(child) if child.name is None else child.get_text()
        for child in node.children
        if child.name is None or "info" not in child.get("class", [])
    )


def normalize(name):
    key = clean(name).lower()
    return ALIASES.get(key, key)


def parse_rank(value):
    match = re.match(r"^[+-]?\d+", clean(value))
    return int(match.group()) if match else None


def validate(rows, label, expected=None):
    if not rows or any(not row["name"] or not isinstance(row["rank"], int) or row["rank"] < 1 for row in rows):
        raise ValueError(f"{label}: invalid or empty ranking")
    if expected is not None and len(rows) != expected:
        raise ValueError(f"{label}: expected {expected} rows, parsed {len(rows)}")
    if len({normalize(row["name"]) for row in rows}) != len(rows):
        raise ValueError(f"{label}: duplicate database names")


def parse_db_engines(html):
    doc = BeautifulSoup(html, "html5lib")
    table = doc.select_one("table.dbi")
    if not table:
        raise ValueError("DB-Engines: ranking table missing")
    count = re.search(r"(\d+)\s+systems in ranking,\s+([A-Za-z]+\s+\d{4})", clean(text(table)))
    if not count:
        raise ValueError("DB-Engines: ranking count or period missing")
    rows = []
    for row in table.select("tr"):
        link = row.find("a", href=re.compile(r"/en/system/"))
        if not link:
            continue
        cells = row.find_all(["td", "th"], recursive=False)
        name_cell = link.find_parent(["td", "th"])
        index = cells.index(name_cell) if name_cell in cells else -1
        type_cell = cells[index + 1] if 0 <= index < len(cells) - 1 else None
        db_type = clean(without_info(type_cell))
        if not db_type:
            raise ValueError(f"DB-Engines: missing type for {clean(text(link))}")
        rows.append({"name": clean(without_info(link)), "rank": parse_rank(text(cells[0])) if cells else None, "type": db_type})
    validate(rows, "DB-Engines", int(count[1]))
    return {"rows": rows, "period": count[2]}


def parse_brandur(html):
    doc = BeautifulSoup(html, "html5lib")
    table = doc.select_one("table.rankings")
    if not table:
        raise ValueError("Brandur: ranking table missing")
    rows = [
        {"rank": parse_rank(text(rank)), "name": clean(text(row.select_one("th.name")))}
        for row in table.select("tr")
        if (rank := row.select_one("td.rank"))
    ]
    all_filter = doc.select_one('button.filter[data-category=""]')
    count = clean(text(all_filter.select_one(".count") if all_filter else None))
    if not count.isascii() or not count.isdigit():
        raise ValueError("Brandur: ranking count missing")
    validate(rows, "Brandur", int(count))
    period = clean(text(doc.select_one("button.month")))
    if not period:
        raise ValueError("Brandur: ranking period missing")
    return {"rows": rows, "period": period}


def parse_consensus(html):
    doc = BeautifulSoup(html, "html5lib")
    panel = doc.select_one("section.rankings-panel")
    if not panel:
        raise ValueError("The Consensus: ranking panel missing")
    rows = [
        {"rank": parse_rank(text(row.select_one(".company-rank"))), "name": clean(text(row.select_one(".local-company")))}
        for row in panel.select(".job-row")
    ]
    count = re.search(r"(\d+)\s+databases,\s+ranked", clean(text(doc.select_one(".posts-filter-count"))), re.IGNORECASE)
    if not count:
        raise ValueError("The Consensus: ranking count missing")
    validate(rows, "The Consensus", int(count[1]))
    updated = doc.select_one(".posts-filter-updated")
    date = updated.select_one("time") if updated else doc.select_one("time")
    return {"rows": rows, "period": date.get("datetime") if date else None}


def fuse(primary, brandur, consensus):
    for rows, label in ((primary, "DB-Engines"), (brandur, "Brandur"), (consensus, "The Consensus")):
        validate(rows, label)
    br = {normalize(row["name"]): row["rank"] for row in brandur}
    tc = {normalize(row["name"]): row["rank"] for row in consensus}
    result = []
    for row in primary:
        ranks = {"dbEngines": row["rank"], "brandur": br.get(normalize(row["name"])), "consensus": tc.get(normalize(row["name"]))}
        present = [rank for rank in ranks.values() if rank is not None]
        if len(present) >= 2:
            score = 0.0
            for rank in present:
                score += 1 / (60 + rank)
            result.append({"name": row["name"], "type": row["type"], "score": score, "sourceRanks": ranks})
    if not result:
        raise ValueError("No databases matched across at least two sources")
    result.sort(key=lambda row: (-row["score"], row["sourceRanks"]["dbEngines"], row["name"]))
    return [{"rank": index, **row} for index, row in enumerate(result, 1)]


def make_snapshot(db_engines, brandur, consensus, now=None):
    now = (now or datetime.now(timezone.utc)).astimezone(timezone.utc)
    datasets = {"dbEngines": db_engines, "brandur": brandur, "consensus": consensus}
    return {
        "month": now.strftime("%m.%Y"),
        "generatedAt": now.isoformat(timespec="milliseconds").replace("+00:00", "Z"),
        "sources": {key: {"url": SOURCES[key], "period": data["period"]} for key, data in datasets.items()},
        "rankings": fuse(db_engines["rows"], brandur["rows"], consensus["rows"]),
    }
