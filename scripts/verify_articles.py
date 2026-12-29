"""Verify the actual Pages response, not just the commit or the build request."""
import json
import time
from pathlib import Path
from urllib.request import urlopen
from urllib.error import URLError


def verify(expected, attempts=30):
    for attempt in range(attempts):
        if attempt:
            time.sleep(20)
        try:
            with urlopen(f"https://ai.hjhai.xyz/data/latest.json?check={int(time.time())}", timeout=8) as response:
                live = json.load(response)
            if live == expected:
                print("Live edition verified:", live["scanned_at"], live["curated_count"])
                return
        except (URLError, TimeoutError, ValueError) as exc:
            print("Pending:", type(exc).__name__)
    raise RuntimeError("Public edition did not match the published JSON before timeout")


if __name__ == "__main__":
    path = Path(__file__).resolve().parents[1] / "docs/data/latest.json"
    verify(json.loads(path.read_text(encoding="utf-8")))
