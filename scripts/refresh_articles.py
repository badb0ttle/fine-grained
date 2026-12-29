"""Build the Pages article feed without relying on the private API or its SQLite DB."""
import json
import re
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from html import unescape
from urllib.parse import urlsplit

from pipeline import REPO_DIR, SOURCES, scanner, scorer

UTC = timezone.utc
SHANGHAI = timezone(timedelta(hours=8))
MAX_AGE = timedelta(days=14)


def fetch(source):
    reader = scanner.fetch_wp_api if source.get("type") == "wp_api" else scanner.fetch_feed
    return reader(source, retries=1) or []


def candidate(row, now):
    if not all(isinstance(row.get(k), str) for k in ("title", "link", "published", "summary")):
        return None
    link = row["link"].strip()
    try:
        parts = urlsplit(link)
        published = datetime.fromisoformat(row["published"])
    except ValueError:
        return None
    if (parts.scheme not in ("http", "https") or not parts.hostname or parts.username is not None
            or parts.password is not None or "\\" in link or any(c.isspace() for c in link)):
        return None
    source = row["source_name"]
    # RSS timestamps are UTC. The WordPress adapter returns the site's local date.
    if published.tzinfo is None:
        published = published.replace(tzinfo=SHANGHAI if source == "量子位" else UTC)
    published = published.astimezone(UTC)
    if not timedelta(0) <= now - published <= MAX_AGE:
        return None

    title = unescape(row["title"]).strip()
    if not title or title == "Untitled":
        return None
    summary = " ".join(unescape(row["summary"]).split())
    if source == "BestBlogs":
        summary = summary.removeprefix("📌 一句话摘要").split("📝")[0].strip()
    category = row["category"]
    relevance = scorer.score_relevance(title, summary, category)
    if category in ("中文媒体", "Blog") and not relevance and not re.search(
        r"AI|智能|机器人|模型|算力|芯片|推理|生成式", title + " " + summary
    ):
        return None
    score = scorer.compute_total(
        scorer.score_authority(source), scorer.score_timeliness(published.strftime("%Y-%m-%d %H:%M:%S")),
        scorer.score_depth(title, summary), relevance,
    )
    return dict(title=title, link=link, source=source, category=category,
                summary=summary[:300], published=published.isoformat(timespec="seconds"),
                is_paper=category == "Paper", score=round(score, 1))


def build(batches, previous, now):
    rows = [article for batch in batches for row in batch if (article := candidate(row, now))]
    # A failed or replayed scan must never turn an old feed into a fresh-looking one.
    if len({r["source"] for r in rows}) < 3 or len({r["link"] for r in rows}) < 5:
        raise ValueError("Too few usable sources or articles, keeping last successful feed")
    if max(datetime.fromisoformat(r["published"]) for r in rows) < now - timedelta(days=3):
        raise ValueError("No recent source data, keeping last successful feed")

    previous_by_url = {r["link"]: r for r in previous["articles"]}
    # Retain recent picks during a partial outage, without letting archived articles
    # from a legacy feed displace the new scan.
    fresh = {r["link"]: r for r in rows}
    for link, old in previous_by_url.items():
        if link in fresh and old["title"] == fresh[link]["title"]:
            for key in ("title_cn", "summary_cn", "why_it_matters"):
                if old.get(key):
                    fresh[link][key] = old[key]
        elif previous.get("feed_version") == 1 and link not in fresh:
            if datetime.fromisoformat(old["published"]) >= now - MAX_AGE:
                fresh[link] = old

    counts = Counter()
    selected = []
    seen = set()
    # Rank within each day, cap each publisher and avoid flooding the feed with arXiv.
    for item in sorted(fresh.values(), key=lambda a: (a["published"][:10], a["score"], a["published"]), reverse=True):
        title = item["title"].casefold()
        if title in seen or counts[item["source"]] >= 6 or counts[item["category"]] >= 15:
            continue
        counts[item["source"]] += 1
        counts[item["category"]] += 1
        seen.add(title)
        selected.append(item)
        if len(selected) == 50:
            break
    if len(selected) < 5:
        raise ValueError("Too few distinct picks")
    stamp = now.isoformat(timespec="seconds")
    newest = max(r["published"] for r in selected)
    if datetime.fromisoformat(newest) < now - timedelta(days=3):
        raise ValueError("No recent picks")
    return dict(feed_version=1, scanned_at=stamp, newest_published=newest, total_sources=len(batches),
                successful_sources=len({r["source"] for r in rows}), total_articles=sum(map(len, batches)),
                curated_count=len(selected), articles=selected)


def main():
    output = REPO_DIR / "docs/data/latest.json"
    previous = json.loads(output.read_text(encoding="utf-8"))
    with ThreadPoolExecutor(max_workers=6) as pool:
        batches = list(pool.map(fetch, SOURCES))
    result = build(batches, previous, datetime.now(UTC))
    payload = json.dumps(result, ensure_ascii=False, indent=2) + "\n"
    for path in (REPO_DIR / "data/latest.json", output):
        path.write_text(payload, encoding="utf-8")
    print(f"{result['scanned_at']} | {result['successful_sources']}/{len(SOURCES)} feeds | "
          f"{result['curated_count']} picks | newest {max(r['published'] for r in result['articles'])}")


if __name__ == "__main__":
    main()
