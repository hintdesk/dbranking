import unittest
from datetime import datetime, timezone

from scripts.ranking import fuse, make_snapshot, parse_brandur, parse_consensus, parse_db_engines


PRIMARY = """<table class="dbi"><tr><td>3 systems in ranking, December 2026
<tr><td>1.<td>1.<td>1.<th><a href="/en/system/PostgreSQL">PostgreSQL <span class="info">badge</span></a><th><a>Relational</a>, Multi-model <span class="info">details</span><td>1
<tr><td>2.<td>2.<td>2.<th><a href="/en/system/Microsoft+SQL+Server">Microsoft SQL Server</a><th><a>Relational</a><td>2
<tr><td>3.<td>3.<td>3.<th><a href="/en/system/Alone">Alone</a><th><a>Document</a><td>3</table>"""
BRANDUR = """<button class="month">November 2026</button><button class="filter" data-category="">All <span class="count">2</span></button><table class="rankings"><thead><tr><th class="name">Database</th></tr></thead><tbody>
<tr><td class="rank">1</td><th class="name"><a>Postgres</a></th></tr>
<tr><td class="rank">2</td><th class="name"><a>SQL Server</a></th></tr></tbody></table>"""
CONSENSUS = """<span class="posts-filter-count">2 databases, ranked.</span><span class="posts-filter-updated"><time datetime="2026-12-21T14:08:39Z"></time></span><section class="rankings-panel"><div class="job-row"><span class="company-rank">1</span><a class="local-company">SQL Server</a></div><div class="job-row"><span class="company-rank">2</span><a class="local-company">PostgreSQL</a></div></section>"""


class RankingTests(unittest.TestCase):
    def test_parse_and_fuse_matches_with_aliases_and_excludes_badges(self):
        db, brandur, consensus = parse_db_engines(PRIMARY), parse_brandur(BRANDUR), parse_consensus(CONSENSUS)
        rows = fuse(db["rows"], brandur["rows"], consensus["rows"])
        self.assertEqual([row["name"] for row in rows], ["PostgreSQL", "Microsoft SQL Server"])
        self.assertEqual(rows[0]["type"], "Relational, Multi-model")
        self.assertEqual(rows[0]["score"], 1 / 61 + 1 / 61 + 1 / 62)
        self.assertEqual(rows[1]["sourceRanks"], {"dbEngines": 2, "brandur": 2, "consensus": 1})
        self.assertEqual(brandur["period"], "November 2026")
        self.assertEqual(consensus["period"], "2026-12-21T14:08:39Z")

    def test_rejects_missing_incomplete_and_duplicate_rankings(self):
        cases = [
            (parse_db_engines, "<html></html>"),
            (parse_db_engines, PRIMARY.replace("3 systems", "4 systems")),
            (parse_brandur, BRANDUR.replace('class="count">2', 'class="count">3')),
            (parse_consensus, CONSENSUS.replace("2 databases", "3 databases")),
            (parse_brandur, BRANDUR.replace("SQL Server", "Postgres")),
        ]
        for parser, html in cases:
            with self.subTest(parser=parser.__name__), self.assertRaises(ValueError):
                parser(html)
        with self.assertRaises(ValueError):
            fuse([{"name": "Only", "rank": 1, "type": "Document"}], [], [])

    def test_snapshot_uses_utc_and_original_source_periods(self):
        snapshot = make_snapshot(parse_db_engines(PRIMARY), parse_brandur(BRANDUR), parse_consensus(CONSENSUS), datetime(2026, 12, 15, tzinfo=timezone.utc))
        self.assertEqual(snapshot["month"], "12.2026")
        self.assertEqual(snapshot["generatedAt"], "2026-12-15T00:00:00.000Z")
        self.assertEqual(snapshot["sources"]["brandur"]["period"], "November 2026")
        self.assertEqual(snapshot["rankings"][0]["rank"], 1)

    def test_ties_use_primary_rank(self):
        primary = [{"name": "A", "rank": 1, "type": "R"}, {"name": "B", "rank": 2, "type": "R"}]
        result = fuse(primary, [{"name": "A", "rank": 2}, {"name": "B", "rank": 1}], [{"name": "Other", "rank": 1}])
        self.assertEqual([row["name"] for row in result], ["A", "B"])

    def test_score_preserves_existing_left_to_right_rounding(self):
        primary = [{"name": "A", "rank": 4, "type": "R"}]
        secondary = [{"name": "A", "rank": 1}]
        score = fuse(primary, secondary, secondary)[0]["score"]
        self.assertEqual(score, (1 / 64 + 1 / 61) + 1 / 61)
