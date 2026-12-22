import json
import os
import tempfile
import threading
import time
import unittest
from datetime import datetime, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from unittest.mock import patch

from scripts.build import build
from scripts.ranking import SOURCES
from scripts.update import fetch_consensus, fetch_page, update
from test_ranking import BRANDUR, CONSENSUS, PRIMARY


NOW = datetime(2026, 12, 15, tzinfo=timezone.utc)
PAGES = {SOURCES["dbEngines"]: PRIMARY, SOURCES["brandur"]: BRANDUR}


class WorkflowTests(unittest.TestCase):
    def test_update_prefers_live_and_records_provenance(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            saved = root / "consensus.html"
            saved.write_text("<html>invalid fallback</html>", encoding="utf-8")
            snapshot = update(root, NOW, lambda url: PAGES[url], lambda url: CONSENSUS, saved)
            self.assertEqual(snapshot["sources"]["consensus"]["access"], "direct")
            persisted = json.loads((root / "12.2026.json").read_text(encoding="utf-8"))
            self.assertEqual(persisted, snapshot)
            self.assertEqual(persisted["rankings"][0]["name"], "PostgreSQL")

    def test_falls_back_when_live_request_fails_or_is_invalid(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            saved = root / "consensus.html"
            saved.write_text(CONSENSUS, encoding="utf-8")
            def unavailable(url):
                raise OSError("HTTP 403")
            for fetch in (unavailable, lambda url: "<html>blocked</html>"):
                with self.subTest(fetch=fetch):
                    snapshot = update(root, NOW, lambda url: PAGES[url], fetch, saved)
                    self.assertEqual(snapshot["sources"]["consensus"]["access"], "file")
                    self.assertEqual(snapshot["rankings"][0]["sourceRanks"]["consensus"], 2)

    def test_failures_do_not_overwrite_existing_snapshot(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            target = root / "12.2026.json"
            target.write_text("previous data", encoding="utf-8")
            def fail(url):
                raise OSError("HTTP 403")
            for source, live, fallback in [
                (fail, lambda url: CONSENSUS, root / "missing.html"),
                (lambda url: PAGES[url], fail, root / "missing.html"),
            ]:
                with self.subTest(source=source), self.assertRaises(OSError):
                    update(root, NOW, source, live, fallback)
                self.assertEqual(target.read_text(encoding="utf-8"), "previous data")
            invalid = root / "invalid.html"
            invalid.write_text("<html>invalid</html>", encoding="utf-8")
            with self.assertRaises(ValueError):
                update(root, NOW, lambda url: PAGES[url], fail, invalid)
            self.assertEqual(target.read_text(encoding="utf-8"), "previous data")

    def test_build_publishes_manifest_in_chronological_order(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            (root / "site").mkdir()
            (root / "data").mkdir()
            (root / "site" / "index.html").write_text("site", encoding="utf-8")
            for month in ("01.2027", "12.2026"):
                (root / "data" / f"{month}.json").write_text(json.dumps({"month": month, "rankings": []}), encoding="utf-8")
            build(root)
            self.assertEqual(json.loads((root / "_site" / "data" / "index.json").read_text()), ["12.2026.json", "01.2027.json"])
            self.assertEqual((root / "_site" / "index.html").read_text(), "site")

    def test_tls_override_is_limited_to_other_sources(self):
        class Response:
            status_code = 200
            text = "ok"

        with patch.dict(os.environ, {"DBRANKING_INSECURE_TLS": "1"}), patch("scripts.update.requests.get", return_value=Response()) as get:
            self.assertEqual(fetch_page("https://example.com"), "ok")
            self.assertFalse(get.call_args.kwargs["verify"])
            self.assertEqual(fetch_consensus("https://example.com"), "ok")
            self.assertNotIn("verify", get.call_args.kwargs)

    def test_fetch_page_fails_for_http_errors_and_stalled_bodies(self):
        class Handler(BaseHTTPRequestHandler):
            def do_GET(self):
                if self.path == "/error":
                    self.send_response(404)
                    self.end_headers()
                else:
                    self.send_response(200)
                    self.end_headers()
                    self.wfile.write(b"partial")
                    self.wfile.flush()
                    time.sleep(1)

            def log_message(self, *args):
                pass

        server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            url = f"http://127.0.0.1:{server.server_port}"
            with self.assertRaisesRegex(ValueError, "HTTP 404"):
                fetch_page(url + "/error")
            with self.assertRaises(OSError):
                fetch_page(url + "/slow", timeout=0.4)
        finally:
            server.shutdown()
            server.server_close()
            thread.join()
