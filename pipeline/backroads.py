"""Back roads (plan 20): put exports built before the rule in line with it.

    python -m pipeline.backroads --out E:/sunday-line-data/out [--states co,ca]

The build applies `rules.back_road` itself from now on. This reads what the rule
needs (road class, buildings along it, owner, surface tags) from each state's
candidates.geojson and adds the reason to its export.json, so the roads move to
Needs a check without building the states again. Running it again changes nothing.
"""
from __future__ import annotations

import argparse
import json
import os
import sys
from pathlib import Path

from .config import DATA_DIR, load_scoring
from .rules import BACK_ROAD, back_road

# A reason about the surface is already there: the photo note, a gravel tag, or federal data.
SURFACE_WORDS = ("aerial photos", "unpaved", "gravel")


def is_back_road(p: dict, cfg: dict) -> bool:
    return back_road(
        highway=p.get("highway"), maintained_by=p.get("maintained_by"),
        untagged_share=(p.get("surface_shares") or {}).get("untagged", 0),
        pavement_measured=bool(p.get("pavement_measured")), homes_per_km=p.get("homes_per_km"),
        name=p.get("osm_name") or p.get("name"), ref=p.get("ref"), cfg=cfg)


def flag(data: dict, props: dict[str, dict], cfg: dict) -> int:
    """Adds the reason to the roads the rule picks; returns how many changed.
    A person's check stands, and a road already off the list for its surface keeps that reason."""
    n = 0
    for r in data["roads"]:
        p = props.get(r["id"])
        if p is None or r.get("checked") or r["category"] == "gravel" or BACK_ROAD in r["excluded"]:
            continue
        if any(w in e for e in r["excluded"] for w in SURFACE_WORDS):
            continue
        if not is_back_road(p, cfg):
            continue
        r["excluded"] = [*r["excluded"], BACK_ROAD]
        if r["category"] == "drivers":
            r["category"] = "unsure"
        n += 1
    return n


def apply(out: Path, states: list[str]) -> int:
    cfg = load_scoring()
    for st in states or sorted(d.name for d in out.iterdir() if (d / "export.json").exists() and len(d.name) == 2):
        path = out / st / "export.json"
        feats = json.loads((out / st / "candidates.geojson").read_text(encoding="utf-8"))["features"]
        props = {f["properties"]["id"]: f["properties"] for f in feats}
        data = json.loads(path.read_text(encoding="utf-8"))
        n = flag(data, props, cfg)
        if n:
            tmp = path.with_suffix(".tmp")
            tmp.write_text(json.dumps(data, separators=(",", ":")), encoding="utf-8")
            os.replace(tmp, path)
        print(f"{st}: {n} back roads moved to Needs a check", flush=True)
    return 0


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", type=Path, default=DATA_DIR / "out")
    ap.add_argument("--states", default="")
    args = ap.parse_args()
    return apply(args.out, [s for s in args.states.split(",") if s])


if __name__ == "__main__":
    sys.exit(main())
