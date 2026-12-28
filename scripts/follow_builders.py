"""Prepare two public feeds for an editor, then validate and publish only the digest.

Raw material stays in the caller's private working directory. The published file
is also the rolling history, so a new checkout needs no separate state database.
"""
import argparse
import base64
import json
import re
import subprocess
import sys
import xml.etree.ElementTree as ET
from datetime import datetime, timedelta, timezone
from pathlib import Path
from urllib.parse import urlparse

UPSTREAM = "https://raw.githubusercontent.com/zarazhangrui/follow-builders/main/"
CONTENTS = "repos/badb0ttle/fine-grained/contents/docs/data/follow_builders.json"
RSS = {
    "Unsupervised Learning": "https://feeds.simplecast.com/dOSE_bdP",
    "No Priors": "https://feeds.megaphone.fm/nopriors",
    "Training Data": "https://feeds.megaphone.fm/trainingdata",
    "The MAD Podcast with Matt Turck": "https://anchor.fm/s/f2ee4948/podcast/rss",
    "AI & I by Every": "https://anchor.fm/s/ed1f5584/podcast/rss",
}
LIMITS = {"builders": (5, 30), "podcasts": (1, 8)}


def fetch(url):
    return subprocess.check_output([
        "curl", "--disable", "-fsSL", "--proto", "=https", "--max-time", "30",
        "--retry", "2", "--max-filesize", "8000000", url,
    ])


def get_snapshot():
    response = json.loads(subprocess.check_output(["gh", "api", CONTENTS + "?ref=main"]))
    return response["sha"], json.loads(base64.b64decode(response["content"]))


def timestamp(s):
    dt = datetime.fromisoformat(s.replace("Z", "+00:00"))
    if dt.tzinfo is None:
        raise ValueError("Missing time zone")
    return dt.astimezone(timezone.utc)


def short(s, limit=160):
    if not isinstance(s, str) or not 0 < len(s.strip()) <= limit:
        raise ValueError("Invalid field or length")
    return s.strip()


def episode_link(item):
    url = item["url"]
    if re.fullmatch(r"https://www\.youtube\.com/watch\?v=[\w-]+", url):
        return url, "episode"
    if not re.fullmatch(r"https://www\.youtube\.com/(?:@[\w.-]+(?:/videos)?|playlist\?list=[\w-]+)", url):
        raise ValueError("Unexpected podcast URL")
    # A channel URL from the feed does not identify an episode.
    if item["name"] in RSS:
        try:
            root = ET.fromstring(fetch(RSS[item["name"]]))
            for entry in root.iter("item"):
                if entry.findtext("guid") == item["guid"]:
                    link = entry.findtext("link", "").strip()
                    parsed = urlparse(link)
                    if parsed.scheme == "https" and parsed.hostname and not parsed.username:
                        return link, "episode"
        except (ET.ParseError, subprocess.CalledProcessError, ValueError) as exc:
            print(f"RSS lookup failed: {exc}", file=sys.stderr)
    return url, "channel"


def candidates(kind, feed, previous, now):
    generated = timestamp(feed["generatedAt"])
    if not timedelta(minutes=-15) <= now - generated <= timedelta(hours=48):
        raise ValueError(f"Stale or future feed: {generated}")
    if feed.get("errors"):
        print(f"{kind}: {len(feed['errors'])} upstream warnings", file=sys.stderr)
    seen = {item["id"] for item in previous[kind]}
    result = []
    if kind == "builders":
        for author in feed["x"]:
            handle = author["handle"]
            if not re.fullmatch(r"[A-Za-z0-9_]{1,30}", handle):
                continue
            for post in author["tweets"]:
                uid = post["id"]
                if uid in seen or not re.fullmatch(r"[0-9]{1,24}", uid):
                    continue
                url = f"https://x.com/{handle}/status/{uid}"
                if post["url"] != url or not timedelta(minutes=-15) <= now - timestamp(post["createdAt"]) <= timedelta(days=3):
                    continue
                text = post["text"].strip()
                if len(re.sub(r"https?://\S+", "", text).strip()) < 45:
                    continue
                result.append(dict(id=uid, name=short(author["name"]), handle=handle,
                                   url=url, date=post["createdAt"], text=text[:3000]))
                seen.add(uid)
        return result[:60]
    for episode in feed["podcasts"]:
        uid = short(episode["guid"], 300)
        if uid in seen or not episode["transcript"].strip():
            continue
        if not timedelta(minutes=-15) <= now - timestamp(episode["publishedAt"]) <= timedelta(days=17):
            continue
        url, target = episode_link(episode)
        result.append(dict(id=uid, name=short(episode["name"]), date=episode["publishedAt"],
                           title=short(episode["title"], 350), url=url, target=target,
                           text=short(episode["transcript"], 500000)))
        break
    return result


def prepare(previous):
    batch, errors = {}, []
    now = datetime.now(timezone.utc)
    for kind, filename in [("builders", "feed-x.json"), ("podcasts", "feed-podcasts.json")]:
        try:
            batch[kind] = candidates(kind, json.loads(fetch(UPSTREAM + filename)), previous, now)
        except (ValueError, TypeError, KeyError, AttributeError, subprocess.CalledProcessError) as exc:
            print(f"{kind} unavailable: {exc}", file=sys.stderr)
            errors.append(kind)
            batch[kind] = []
    if len(errors) == 2:
        raise RuntimeError("Both feeds failed. Keeping published snapshot.")
    return batch


def bilingual(value, limit):
    texts = {lang: short(value[lang], limit) for lang in ("zh", "en")}
    if not re.search(r"[\u4e00-\u9fff]", texts["zh"]) or any("://" in s for s in texts.values()):
        raise ValueError("Expected Chinese and English plain text")
    return texts


def merge(previous, batch, edits):
    output = {}
    for kind, (per_run, history) in LIMITS.items():
        pool = {item["id"]: item for item in batch[kind]}
        old = previous[kind]
        if not isinstance(edits[kind], list) or len(edits[kind]) > per_run:
            raise ValueError("Invalid number of selections")
        additions = []
        known = {item["id"] for item in old}
        for entry in edits[kind]:
            uid = entry["id"]
            if uid in known or uid not in pool:
                raise ValueError("Duplicate or unknown source")
            known.add(uid)
            source = pool[uid]
            # Metadata comes from the feed. Never copy a transcript, bio or editor-supplied URL.
            keys = ("id", "name", "date", "url") + (("handle",) if kind == "builders" else ("title", "target"))
            item = {k: source[k] for k in keys}
            item["headline"] = bilingual(entry["headline"], 100)
            item["summary"] = bilingual(entry["summary"], 500)
            if kind == "podcasts":
                points = entry["points"]
                if not isinstance(points, list) or not 3 <= len(points) <= 5:
                    raise ValueError("Expected 3–5 podcast insights")
                item["points"] = []
                for point in points:
                    at = point.get("at", "")
                    if at and (not re.fullmatch(r"(?:\d{1,2}:)?\d{2}:[0-5]\d", at)
                               or at not in source["text"]):
                        raise ValueError("Unknown timestamp")
                    item["points"].append({"at": at, **bilingual(point, 550)})
            additions.append(item)
        output[kind] = sorted(additions + old, key=lambda row: timestamp(row["date"]), reverse=True)[:history]
    return output


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=["prepare", "render", "publish"])
    parser.add_argument("work", type=Path)
    parser.add_argument("--initial", action="store_true", help="Bootstrap a local preview only")
    args = parser.parse_args()
    folder = args.work.resolve()
    if folder.is_relative_to(Path(__file__).resolve().parents[1]):
        parser.error("Use a private directory outside the checkout")
    folder.mkdir(mode=0o700, parents=True, exist_ok=True)
    path = folder / "batch.json"
    if args.action == "prepare":
        sha, previous = ("", {k: [] for k in LIMITS}) if args.initial else get_snapshot()
        batch = prepare(previous)
        with path.open("x") as f:
            json.dump(dict(sha=sha, previous=previous, batch=batch), f, ensure_ascii=False)
        print({k: len(v) for k, v in batch.items()})
        return
    state = json.loads(path.read_text())
    result = merge(state["previous"], state["batch"], json.loads((folder / "edits.json").read_text()))
    if result == state["previous"]:
        print("No changes")
        return
    content = json.dumps(result, indent=2, ensure_ascii=False) + "\n"
    (folder / "follow_builders.json").write_text(content)
    if args.action == "publish":
        if not state["sha"] or get_snapshot()[0] != state["sha"]:
            parser.error("Missing or changed base. Prepare a new batch.")
        payload = dict(message="chore: refresh AllOfAI builder insights", sha=state["sha"],
                       branch="main", content=base64.b64encode(content.encode()).decode())
        subprocess.run(["gh", "api", "--method", "PUT", CONTENTS, "--input", "-", "--jq",
                        ".commit.html_url"], input=json.dumps(payload), text=True, check=True)


if __name__ == "__main__":
    main()
