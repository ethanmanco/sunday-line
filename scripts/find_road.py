"""Look up roads in the published names files, to place a nickname (plan 113).

    python scripts/find_road.py AR "AR 123"            rows whose name has the text
    python scripts/find_road.py AR "AR 23" -93.8 35.8  the same, nearest that point first
    python scripts/find_road.py AR "" -93.8 35.8       any road near that point

Prints: name | near | lng, lat (where the road starts) | Overall | miles from the point
"""

import json
import math
import sys
from pathlib import Path

CELLS = Path(__file__).resolve().parent.parent / "public" / "data" / "us" / "cells"


def miles(a, b):
    dy = (a[1] - b[1]) * 69.05
    dx = (a[0] - b[0]) * 69.17 * math.cos(math.radians((a[1] + b[1]) / 2))
    return math.hypot(dx, dy)


def main() -> None:
    sys.stdout.reconfigure(encoding="utf-8")
    st, text = sys.argv[1].upper(), sys.argv[2].lower()
    at = (float(sys.argv[3]), float(sys.argv[4])) if len(sys.argv) > 4 else None
    rows = json.loads((CELLS / f"names-{st}.json").read_text(encoding="utf-8"))["roads"]
    hits = [r for r in rows if text in r[1].lower()]
    hits.sort(key=(lambda r: miles(at, (r[3], r[4]))) if at else (lambda r: -r[5]))
    for r in hits[:40]:
        far = f" | {miles(at, (r[3], r[4])):.1f} mi" if at else ""
        print(f"{r[1]} | near {r[2]} | {r[3]}, {r[4]} | {r[5]}{far}")
    if not hits:
        print("nothing matches")


if __name__ == "__main__":
    main()
