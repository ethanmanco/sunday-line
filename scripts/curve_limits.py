"""Posted limits by how fast the curves let you go (plan 14.8).

    .venv/Scripts/python.exe scripts/curve_limits.py [--out-dir E:/sunday-line-data/out]

A road with no posted limit gets the typical limit of roads like it (13.27), the
same on a mountain road as on a straight one. Posted limits fall with the
curves: the Tail of the Dragon is posted 30, while mountain roads with a guessed
45 outscored it. This measures, on roads at least 3 km long with one posted limit
along their whole length, how the limit falls with the pace their curves allow
(the shape drive's average speed, capped at 55 mph like Twisty, from the build's
own bins where the export has them, else from the export line), so the build can
keep a guess from running above what roads with those curves are posted.

Residential and service streets are left out: they're posted 25 whatever their
curves, and their guess is already 25. County and city roads are pooled as
"local" (they're posted alike at the same pace); state roads are kept apart
(states post twisty routes 55 as often as not).

The limit kept is the 75th percentile, not the median: a guess is capped only
where three in four roads with those curves are posted at or below it.

Writes pipeline/tables/curve_limits.json (derived numbers only): "group|pace" ->
[limit mph, km behind it], pace in 5 mph steps (the lower end), across all states.
"""
from __future__ import annotations

import argparse
import csv
import json
import sys
import time
import tomllib
from collections import Counter, defaultdict
from pathlib import Path

import numpy as np
from pyproj import Transformer

REPO = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(REPO))

from pipeline import drive  # noqa: E402
from pipeline.polyline import decode  # noqa: E402

MIN_KM = 25.0
MIN_ROAD_M = 3000
STEP = 5
SHARE = 0.75
SKIP = ("residential", "living_street", "service")
GROUP = {"state": "state", "county": "local", "city": "local", "town": "local", None: "local"}


def pace_band(mph: float) -> int:
    """5 mph steps from 15 to 50 (lower end)."""
    return int(min(50, max(15, STEP * (mph // STEP))))


def percentile(c: Counter, share: float) -> int:
    tot, run = sum(c.values()), 0.0
    for v in sorted(c):
        run += c[v]
        if run >= share * tot:
            return v
    return max(c)


def build_pace(r: dict) -> float | None:
    """The shape drive's average mph as the build measured it, on the raw map
    geometry (the bins' rt, plan 14.6). The simplified export line reads gentle
    curves about 3 mph slower, so it's only the fallback."""
    b = r.get("bins") or {}
    if not b.get("rt") or not sum(b["rt"]):
        return None
    return sum(b["d"]) / sum(b["rt"]) / drive.MPH


def shape_pace(line: str, fwd, cfg: dict) -> float | None:
    """Average mph of the shape drive along an export line."""
    lonlat = np.array(decode(line))
    if len(lonlat) < 3:
        return None
    x, y = fwd.transform(lonlat[:, 0], lonlat[:, 1])
    xy = np.column_stack([x, y])
    cap = cfg["drive"]["shape_cap_mph"] * drive.MPH
    m = drive.analyze(xy, lambda d: np.full(len(d), cap), cfg["candidate"], cfg["curvature"]["bands"], cfg["drive"])
    return m["avg_speed_ms"] / drive.MPH


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--out-dir", default="E:/sunday-line-data/out")
    args = ap.parse_args()
    cfg = tomllib.loads((REPO / "pipeline" / "scoring.toml").read_text(encoding="utf-8"))
    fwd = Transformer.from_crs(4326, 5070, always_xy=True)
    acc: dict[str, Counter] = defaultdict(Counter)
    t0 = time.time()
    for d in sorted(Path(args.out_dir).iterdir()):
        exp, cand = d / "export.json", d / "candidates.csv"
        if not exp.exists() or not cand.exists():
            continue
        with cand.open(encoding="utf-8") as f:
            highway = {row["id"]: row["highway"] for row in csv.DictReader(f)}
        n = 0
        for r in json.loads(exp.read_text(encoding="utf-8"))["roads"]:
            sp = r.get("speed") or {}
            # One posted limit along the whole road, so the limit belongs to these curves.
            if sp.get("source") != "posted" or sp.get("units") != "mph" or sp.get("min") != sp.get("max"):
                continue
            if highway.get(r["id"]) in SKIP or r["length_m"] < MIN_ROAD_M:
                continue
            pace = build_pace(r) or shape_pace(r["line"], fwd, cfg)
            if pace is None:
                continue
            group = GROUP.get((r.get("pavement") or {}).get("maintained_by"), "local")
            acc[f"{group}|{pace_band(pace)}"][sp["max"]] += r["length_m"] / 1000
            n += 1
        print(f"{d.name}: {n} roads ({time.time() - t0:.0f}s)", flush=True)
    table = {k: [percentile(c, SHARE), round(sum(c.values()))] for k, c in sorted(acc.items()) if sum(c.values()) >= MIN_KM}
    out = {"about": "Posted limit (mph, 75th percentile) on roads 3 km or longer with one posted limit, by owner group "
                    "and the pace their curves allow (shape drive average, 5 mph steps, lower end). Made by scripts/curve_limits.py.",
           "share": SHARE, "min_km": MIN_KM, "step_mph": STEP, "table": table}
    dest = REPO / "pipeline" / "tables" / "curve_limits.json"
    dest.write_text(json.dumps(out, indent=1) + "\n", encoding="utf-8")
    print(table)


if __name__ == "__main__":
    sys.exit(main())
