"""Typical posted limits on roads without a posted limit (plan 13.27).

    .venv/Scripts/python.exe scripts/typical_limits.py [--out-dir E:/sunday-line-data/out]

A county or parish road with no limit in OpenStreetMap or federal data used to
get its state's legal default (55 in Louisiana and Arkansas, 60 in Texas). The
same kinds of roads that do have a posted limit are mostly posted 35 to 45, and
Louisiana DOTD's speed sign survey puts a median of 35 along the parish roads we
gave 55. So a road without a posted limit now gets the most typical posted limit
of roads like it in its state: the same owner (county or city) and road class,
among the candidate roads with posted limits from the last build. Roads with
no federal data that lie inside parks or other protected land are their own
group, "park" (14.10): they're posted 35 where the state's county roads are 55.

Writes pipeline/tables/typical_limits.json (derived numbers only): for each state,
"owner|class" and "owner|*" -> [limit, km of posted road behind it] (owner
county, city or park); and the same
across all states under "national".
"""
from __future__ import annotations

import argparse
import csv
import json
import sys
from collections import Counter, defaultdict
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent
MIN_KM = 25.0  # posted road needed before a typical limit counts
CLASSES = ("secondary", "tertiary", "unclassified", "residential")
OWNER = {"county": "county", "city": "city", "town": "city", None: "county"}
PARK_SHARE = 0.9  # a road this much inside protected land, with no federal data, is a park road


def median(c: Counter) -> int:
    tot, run = sum(c.values()), 0.0
    for v in sorted(c):
        run += c[v]
        if run >= tot / 2:
            return v
    return max(c)


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--out-dir", default="E:/sunday-line-data/out")
    args = ap.parse_args()
    acc: dict[str, dict[str, Counter]] = defaultdict(lambda: defaultdict(Counter))
    for d in sorted(Path(args.out_dir).iterdir()):
        exp, cand = d / "export.json", d / "candidates.csv"
        if not exp.exists() or not cand.exists():
            continue
        with cand.open(encoding="utf-8") as f:
            highway = {row["id"]: row["highway"] for row in csv.DictReader(f)}
        for r in json.loads(exp.read_text(encoding="utf-8"))["roads"]:
            if r["length_m"] < 3000:
                continue  # only the ones on the driver's list are exported, so their limits run high (plan 76)
            sp, pv = r.get("speed") or {}, r.get("pavement") or {}
            own = pv.get("maintained_by")
            if sp.get("source") != "posted" or own == "state" or sp.get("units") != "mph" or not r.get("state"):
                continue
            group, hw, km = OWNER.get(own, "county"), highway.get(r["id"]), r["length_m"] / 1000
            if own is None and (r.get("scenery") or {}).get("protected", 0) >= PARK_SHARE:
                group = "park"  # no federal data, inside a park or other protected land (14.10)
            # The road's main limit: the top of its posted range.
            for key in (f"{group}|{hw}", f"{group}|*") if hw in CLASSES else (f"{group}|*",):
                acc[r["state"]][key][sp["max"]] += km
                acc["*"][key][sp["max"]] += km
    out = {"about": "Typical posted limit (mph) on county and city roads by state, from candidate roads with posted limits. Made by scripts/typical_limits.py.",
           "min_km": MIN_KM, "states": {}, "national": {}}
    for st, cells in sorted(acc.items()):
        table = {k: [median(c), round(sum(c.values()))] for k, c in sorted(cells.items()) if sum(c.values()) >= MIN_KM}
        if st == "*":
            out["national"] = table
        elif table:
            out["states"][st] = table
    dest = REPO / "pipeline" / "tables" / "typical_limits.json"
    dest.write_text(json.dumps(out, indent=1) + "\n", encoding="utf-8")
    for st in ("Louisiana", "Arkansas", "Texas", "Mississippi"):
        print(st, out["states"].get(st))
    print("national", out["national"])


if __name__ == "__main__":
    sys.exit(main())
