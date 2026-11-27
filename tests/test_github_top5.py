"""Top5 独立数据源回归测试。"""
import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import Mock, patch

from scripts import github_top5


def card(name, description, daily, stars="500,000", forks="1,234"):
    # Mirror the labels and links in the public Trending repository cards.
    return f'''<article class="Box-row">
      <h2><a href="/org/{name}">org / {name}</a></h2>
      <p class="tmp-pr-4">{description}</p>
      <span itemprop="programmingLanguage">Python</span>
      <div><a href="/org/{name}/stargazers">{stars}</a>
      <a href="/org/{name}/forks">{forks}</a>
      <span class="float-sm-right"><svg></svg> {daily}</span></div>
    </article>'''


class Top5Tests(unittest.TestCase):
    def fetch(self, *cards):
        response = Mock(text="".join(cards))
        with patch.object(github_top5.requests, "get", return_value=response) as get:
            data = github_top5.fetch_top5()
        get.assert_called_once()
        self.assertEqual(get.call_args.args[0], "https://github.com/trending?since=daily")
        response.raise_for_status.assert_called_once()
        return data

    def test_ranks_daily_gains_not_lifetime_or_page_order(self):
        data = self.fetch(
            card("first", "LLM toolkit", "99 stars today"),
            card("fast", "AI inference &amp; evaluation", "1,200 stars today", stars="2,001"),
            card("tied", "AI agent", "99 stars today"),
            card("one", "LLM runtime", "1 star today"),
            card("middle", "Machine learning tools", "60 stars today"),
            card("last", "Agentic coding tools", "22 stars today"),
            card("FAST", "AI agent", "1,200 stars today"),
        )
        self.assertEqual(data["source"], "github_trending_daily")
        self.assertEqual(data["source_url"], "https://github.com/trending?since=daily")
        self.assertEqual([r["name"] for r in data["repos"]], ["fast", "first", "tied", "middle", "last"])
        self.assertEqual([r["stars_today"] for r in data["repos"]], [1200, 99, 99, 60, 22])
        top = data["repos"][0]
        self.assertEqual(top["stars"], 2001)
        self.assertEqual(top["forks"], 1234)
        self.assertEqual(top["summary"], "AI inference & evaluation")
        self.assertEqual(top["url"], "https://github.com/org/fast")

    def test_no_filler_or_inferred_gains_and_missing_metadata_stays_unknown(self):
        data = self.fetch(
            card("drag", "SSH agent for hardware keys", "99,000 stars today"),
            card("weekly", "AI model toolkit", "13,500 stars this week"),
            card("missing", "LLM library", "", stars="990,000"),
            card("bad-counter", "LLM library", "1,20 stars today"),
            card("decimal", "LLM library", "2.5 stars today"),
            card("zero", "RAG toolkit", "0 stars today"),
            card("small", "AI toolkit", "1 star today", stars="", forks=""),
        )
        self.assertEqual([r["full_name"] for r in data["repos"]], ["org/small"])
        self.assertEqual(data["repos"][0]["stars_today"], 1)
        self.assertIsNone(data["repos"][0]["stars"])
        self.assertIsNone(data["repos"][0]["forks"])

    def test_valid_daily_page_without_ai_repos_can_be_empty(self):
        data = self.fetch(card("cli", "Shell completion", "20 stars today"))
        self.assertEqual(data["repos"], [])

    def test_recognizes_agent_tooling_without_matching_generic_agents(self):
        data = self.fetch(
            card("data", "Knowledge infrastructure to make your agents smarter.", "4 stars today"),
            card("workflow", "Editorial diagram design for Claude Code and GitHub Copilot.", "3 stars today"),
            card("keys", "SSH agent for hardware keys", "50 stars today"),
        )
        self.assertEqual([r["name"] for r in data["repos"]], ["data", "workflow"])

    def test_failed_or_wrong_period_page_preserves_previous_snapshot(self):
        for html in ("<html>try again</html>", card("llm", "LLMs", "300 stars this week")):
            with self.subTest(html=html), tempfile.TemporaryDirectory() as tmp:
                target = Path(tmp) / "github_top5.json"
                target.write_text("previous snapshot")
                with patch.object(github_top5.requests, "get", return_value=Mock(text=html)):
                    with self.assertRaisesRegex(ValueError, "stars today"):
                        github_top5.refresh(target)
                self.assertEqual(target.read_text(), "previous snapshot")

    def test_failed_refresh_preserves_existing_file(self):
        """上游失败时保留上次有效数据和时间戳。"""
        with tempfile.TemporaryDirectory() as tmp:
            target = Path(tmp) / "github_top5.json"
            original = '{"generated_at":"old","repos":[]}'
            target.write_text(original)
            with patch.object(github_top5, "fetch_top5", side_effect=ValueError("upstream unavailable")):
                with self.assertRaises(ValueError):
                    github_top5.refresh(target)
            self.assertEqual(target.read_text(), original)

    def test_refresh_writes_canonical_data(self):
        """成功刷新后写入完整数据。"""
        data = {"generated_at": "now", "repos": [{"full_name": "org/repo"}]}
        with tempfile.TemporaryDirectory() as tmp:
            target = Path(tmp) / "github_top5.json"
            with patch.object(github_top5, "fetch_top5", return_value=data):
                github_top5.refresh(target)
            self.assertEqual(json.loads(target.read_text()), data)

    def test_cli_can_write_to_a_staging_path(self):
        html = card("model", "AI toolkit", "20 stars today")
        with tempfile.TemporaryDirectory() as tmp:
            target = Path(tmp) / "staging" / "github_top5.json"
            with patch.object(github_top5.requests, "get", return_value=Mock(text=html)):
                github_top5.main(["--output", str(target)])
            self.assertEqual(json.loads(target.read_text())["repos"][0]["stars_today"], 20)


if __name__ == "__main__":
    unittest.main()
