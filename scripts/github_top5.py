#!/usr/bin/env python3
"""从 GitHub Trending daily 的公开候选中筛选 AI 项目，按 stars today 排序。

简介、累计 Star 和 Fork 也来自榜单卡片，不调用 GitHub API 或推算增量。
运行方式：python -m scripts.github_top5
"""

import argparse
import json
import re
from datetime import datetime, timezone
from pathlib import Path
from tempfile import NamedTemporaryFile

import requests
from bs4 import BeautifulSoup

OUTPUT = Path(__file__).resolve().parent.parent / "data" / "github_top5.json"
TRENDING_URL = "https://github.com/trending?since=daily"
REPO_PATH = re.compile(r"/([A-Za-z0-9-]+)/([A-Za-z0-9_.-]+)/?")
COUNT = r"(?:[0-9]{1,3}(?:,[0-9]{3})+|[0-9]+)"
DAILY_STARS = re.compile(rf"({COUNT})\s+stars?\s+today", re.IGNORECASE)
# Only match AI-specific terms in the repository name/description, not arbitrary
# substrings (e.g. "drag") or generic terms (e.g. "agent" or "inference").
AI_TERMS = re.compile(
    r"\b(?:ai|llms?|slms?|mlops|rag|mcp|agentic|agent[- ]native|agent[- ]skills?|agents? smarter|"
    r"machine[- ]learning|deep[- ]learning|reinforcement[- ]learning|neural[- ]networks?|"
    r"language[- ]models?|diffusion[- ]models?|computer[- ]vision|text[- ]to[- ](?:image|speech)|"
    r"pytorch|tensorflow|openai|claude[- ]code|github[- ]copilot)\b|人工智能|大模型|机器学习|深度学习",
    re.IGNORECASE,
)


def _text(node) -> str:
    return " ".join(node.get_text(" ", strip=True).split()) if node else ""


def _count(node) -> int | None:
    text = _text(node)
    return int(text.replace(",", "")) if re.fullmatch(COUNT, text) else None


def parse_daily_repos(html: str) -> list[dict]:
    """只采纳仓库卡片中明确标为 stars today 的正整数；并列保留原榜单顺序。"""
    repos = []
    seen = set()
    has_daily_rows = False
    for card in BeautifulSoup(html, "html.parser").select("article.Box-row"):
        link = card.select_one("h2 a[href]")
        path = REPO_PATH.fullmatch(link["href"]) if link else None
        if not path:
            continue
        daily = DAILY_STARS.fullmatch(_text(card.select_one("span.float-sm-right")))
        if not daily:
            continue
        has_daily_rows = True
        stars_today = int(daily[1].replace(",", ""))
        owner, name = path.groups()
        full_name = f"{owner}/{name}"
        key = full_name.lower()
        description = _text(card.find("p"))
        if not stars_today or key in seen or not AI_TERMS.search(f"{name.replace('_', ' ')} {description}"):
            continue
        seen.add(key)
        repos.append({
            "full_name": full_name,
            "name": name,
            "owner": owner,
            "description": description,
            "url": f"https://github.com/{full_name}",
            "stars_today": stars_today,
            "stars": _count(card.find("a", href=f"/{full_name}/stargazers")),
            "forks": _count(card.find("a", href=f"/{full_name}/forks")),
            "language": _text(card.select_one('[itemprop="programmingLanguage"]')),
            "summary": description,
        })
    if not has_daily_rows:
        raise ValueError('GitHub Trending returned no repository cards with "stars today"; keeping previous snapshot')
    return sorted(repos, key=lambda repo: repo["stars_today"], reverse=True)[:5]


def fetch_top5() -> dict:
    response = requests.get(
        TRENDING_URL,
        headers={"User-Agent": "AllOfAI-Top5"},
        timeout=15,
        allow_redirects=False,
        auth=lambda request: request,  # Public page: do not use implicit .netrc auth.
    )
    response.raise_for_status()
    repos = parse_daily_repos(response.text)
    return {
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "source": "github_trending_daily",
        "source_url": TRENDING_URL,
        "repos": repos,
    }


def refresh(output: Path = OUTPUT) -> dict:
    """完整抓取成功后原子替换快照，失败不改旧文件。"""
    data = fetch_top5()
    output.parent.mkdir(parents=True, exist_ok=True)
    temporary = None
    try:
        with NamedTemporaryFile(mode="w", encoding="utf-8", dir=output.parent, delete=False) as file:
            temporary = Path(file.name)
            json.dump(data, file, ensure_ascii=False, indent=2)
            file.write("\n")
        temporary.chmod(0o644)  # This is a public static snapshot.
        temporary.replace(output)
    finally:
        if temporary is not None:
            temporary.unlink(missing_ok=True)
    return data


def main(argv: list[str] | None = None) -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, default=OUTPUT, help="JSON output path (default: data/github_top5.json)")
    args = parser.parse_args(argv)
    result = refresh(args.output)
    print(f"Saved {len(result['repos'])} repositories to {args.output}")


if __name__ == "__main__":
    main()
