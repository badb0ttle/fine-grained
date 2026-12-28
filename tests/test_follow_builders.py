import json
import unittest
from datetime import datetime, timezone
from unittest.mock import patch

from scripts import follow_builders as fb

DATE = "2026-10-12T02:00:00Z"
NOW = datetime(2026, 10, 12, 3, tzinfo=timezone.utc)
EMPTY = {"builders": [], "podcasts": []}
COPY = {"zh": "中文摘要", "en": "A summary"}
POST = dict(id="123", createdAt=DATE, url="https://x.com/test/status/123",
            text="A public post discussing reliability in inference systems")
FEED = dict(generatedAt=DATE, x=[dict(name="Person", handle="test", tweets=[POST, POST])])
SHOW = dict(name="Unsupervised Learning", guid="abc", title="Test episode",
            url="https://www.youtube.com/@show", publishedAt=DATE,
            transcript="00:01 A private transcript. 04:10 More notes. 20:00 End.")


class FollowBuildersTest(unittest.TestCase):
    def test_ids_and_urls(self):
        posts = fb.candidates("builders", FEED, EMPTY, NOW)
        self.assertEqual(len(posts), 1)
        self.assertFalse(fb.candidates("builders", FEED, dict(builders=posts), NOW))
        bad = dict(POST, url="https://x.com.evil.invalid/test/status/123")
        feed = dict(FEED, x=[dict(FEED["x"][0], tweets=[bad])])
        self.assertFalse(fb.candidates("builders", feed, EMPTY, NOW))

    def test_old_and_future_feeds(self):
        for stamp in ["2026-10-09T02:00:00Z", "2026-10-13T02:00:00Z"]:
            with self.assertRaises(ValueError):
                fb.candidates("builders", dict(FEED, generatedAt=stamp), EMPTY, NOW)

    @patch.object(fb, "fetch")
    def test_episode_matching_and_source_protection(self, fetch):
        fetch.return_value = b"<rss><item><guid>abc</guid><link>https://show.test/1</link></item></rss>"
        feed = dict(generatedAt=DATE, podcasts=[SHOW])
        episodes = fb.candidates("podcasts", feed, EMPTY, NOW)
        batch = dict(EMPTY, podcasts=episodes)
        edits = dict(EMPTY, podcasts=[dict(id="abc", headline=COPY, summary=COPY,
                     url="https://forged.test", points=[dict(COPY, at=t) for t in ("00:01", "04:10", "20:00")])])
        output = fb.merge(EMPTY, batch, edits)
        self.assertEqual(output["podcasts"][0]["url"], "https://show.test/1")
        self.assertNotIn("private transcript", json.dumps(output))
        self.assertEqual(fb.candidates("podcasts", feed, output, NOW), [])
        fetch.assert_called_once()
        edits["podcasts"][0]["points"][0]["at"] = "09:59"
        with self.assertRaises(ValueError):
            fb.merge(EMPTY, batch, edits)

    def test_channel_fallback_and_no_changes(self):
        with patch.object(fb, "fetch", return_value=b"<rss/>"):
            self.assertEqual(fb.episode_link(SHOW), (SHOW["url"], "channel"))
        self.assertEqual(fb.merge(EMPTY, EMPTY, EMPTY), EMPTY)

    def test_reject_fabricated_or_repeated_ids(self):
        batch = dict(EMPTY, builders=fb.candidates("builders", FEED, EMPTY, NOW))
        for ids in [["999"], ["123", "123"]]:
            with self.assertRaises(ValueError):
                fb.merge(EMPTY, batch, dict(EMPTY, builders=[
                    dict(id=uid, headline=COPY, summary=COPY) for uid in ids]))

    def test_one_bad_feed_keeps_the_other(self):
        with patch.object(fb, "fetch", side_effect=[json.dumps(FEED), "invalid"]), \
                patch.object(fb, "datetime", wraps=datetime) as clock:
            clock.now.return_value = NOW
            data = fb.prepare(EMPTY)
        self.assertEqual(len(data["builders"]), 1)
        self.assertEqual(data["podcasts"], [])
