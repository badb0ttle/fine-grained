import sys
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
from refresh_articles import build, candidate

NOW = datetime(2026, 12, 29, 8, tzinfo=timezone.utc)


def sample(n):
    return dict(title=f"AI model {n}", source_name=f"source {n % 3}", category="Blog",
                link=f"https://example.org/{n}", published="2026-12-29 06:00:00", summary="AI")


class FeedTest(unittest.TestCase):
    def test_date_and_link_guards(self):
        for date in ["Unknown", "2025-10-01", "2030-01-01"]:
            self.assertIsNone(candidate(dict(sample(1), published=date), NOW))
        self.assertIsNone(candidate(dict(sample(1), link="javascript:alert(1)"), NOW))
        self.assertEqual(candidate(dict(sample(1), source_name="量子位",
                                        published="2026-12-29T15:59:00"), NOW)["published"],
                         "2026-12-29T07:59:00+00:00")

    def test_partial_outage_keeps_recent_edits_and_deduplicates(self):
        batches = [[sample(i), sample(i+3), sample(i)] for i in range(3)]
        first = build(batches, {"articles": []}, NOW)
        self.assertEqual(len(first["articles"]), 6)
        first["articles"][0]["title_cn"] = "人工智能"
        second = build(batches + [[]], first, NOW + timedelta(minutes=30))
        self.assertEqual(second["successful_sources"], 3)
        self.assertEqual(second["total_sources"], 4)
        self.assertEqual(second["newest_published"], "2026-12-29T06:00:00+00:00")
        self.assertEqual(second["articles"][0]["title_cn"], "人工智能")
        self.assertNotEqual(first["scanned_at"], second["scanned_at"])

    def test_unsafe_refresh_is_rejected(self):
        rows = [[sample(i), sample(i+3)] for i in range(3)]
        for batches, at in [([], NOW), (rows[:2], NOW), (rows, NOW + timedelta(days=5))]:
            with self.assertRaises(ValueError):
                build(batches, {"articles": []}, at)
