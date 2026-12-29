"""Sunday Line data pipeline.

    python -m pipeline fetch  --region shreveport
    python -m pipeline score  --region shreveport
    python -m pipeline report --region shreveport
    python -m pipeline surface --region shreveport   (aerial-photo gravel check, slow)
    python -m pipeline review --region shreveport    (road-check page data)
    python -m pipeline export --region shreveport    (data file the web app reads)
    python -m pipeline all    --region shreveport
    python -m pipeline tiles                         (merge every export into public/data/us)
    python -m pipeline state-tops                    (states.json from the squares already there)
    python -m pipeline cities                        (cities.json: the best roads near each city; tiles and nicknames run it too)
    python -m pipeline top-gravel                    (the whole country's gravel list, from the blocks already there)
    python -m pipeline top-bounties                  (the bounties list zoomed out, from the map's squares already there)
    python -m pipeline nicknames                     (the search box's nicknames and byways, from the squares already there)
    python -m pipeline map-squares                   (the map's small squares, from the full ones already there)
    python -m pipeline far                           (the zoomed-out map's tiles, from the map's squares already there)
    python -m pipeline check [--release] [--moved]   (look for damage in the exports or the merged files; pipeline/check.py)

One state at a time:

    python -m pipeline states                        (write regions/states/<abbr>.toml)
    python -m pipeline state --region ar [--cleanup] (fetch, overture, hpms, score, export)
    python -m pipeline overture --region ar          (Overture buildings and places for the box)
    python -m pipeline repeat --region dc            (build it twice and compare, to test this PC)

Set SUNDAY_LINE_DATA to keep downloads, caches, and outputs on another drive
(default: the repo's data/ folder). Tiles always write to public/data/us.
"""
from __future__ import annotations

import argparse
import sys
from pathlib import Path

from .config import load_region

STEPS = ["fetch", "score", "surface", "report", "review", "export", "hpms", "overture", "tiles", "all", "states", "state", "state-tops", "cities", "map-squares", "top-gravel", "top-bounties", "nicknames", "far", "check", "repeat"]


def main() -> None:
    p = argparse.ArgumentParser(prog="pipeline")
    p.add_argument("step", choices=STEPS)
    p.add_argument("--region", default="shreveport")
    p.add_argument("--top", type=int, default=20)
    p.add_argument("--cleanup", action="store_true", help="with `state`: delete the state's raw inputs afterwards")
    c = p.add_argument_group("check")
    c.add_argument("--only", help="comma-separated states")
    c.add_argument("--out", type=Path, help="the folder of exports (default: the data folder's out/)")
    c.add_argument("--write-manifest", type=Path, help="save each export's SHA-256 here, if all are fine")
    c.add_argument("--against", type=Path, help="compare the exports with this manifest")
    c.add_argument("--release", action="store_true", help="check public/data/us instead")
    c.add_argument("--moved", action="store_true", help="list verdicts on roads whose ID changed: carried over, waiting, or to check")
    args = p.parse_args()

    if args.step == "check":
        from .check import main as check

        sys.exit(check(args))
    if args.step == "repeat":
        from .states import repeat_check

        sys.exit(0 if repeat_check(args.region, do_cleanup=args.cleanup) else 1)

    if args.step == "states":
        from .states import write_state_files

        write_state_files()
        return
    if args.step == "state":
        from .states import run_state

        run_state(args.region, do_cleanup=args.cleanup)
        return
    if args.step == "tiles":
        from .cities import write as write_cities
        from .tiles import tiles

        tiles()
        print(f"cities.json: {write_cities()} cities")
        return
    if args.step == "state-tops":
        from .tiles import state_tops_from_cells

        state_tops_from_cells()
        return
    if args.step == "cities":
        from .cities import write as write_cities

        print(f"cities.json: {write_cities()} cities")
        return
    if args.step == "top-gravel":
        from .tiles import write_top_gravel

        print(f"top-gravel.json: {write_top_gravel()} roads")
        return
    if args.step == "top-bounties":
        from .tiles import write_top_bounties

        print(f"top-bounties.json: {write_top_bounties()} roads")
        return
    if args.step == "nicknames":
        from .cities import write as write_cities
        from .nicknames import write

        write()
        print(f"cities.json: {write_cities()} cities")
        return
    if args.step == "map-squares":
        from .tiles import map_squares_from_cells

        map_squares_from_cells()
        return
    if args.step == "far":
        from .far import main as far

        far()
        return

    region = load_region(args.region)

    if args.step in ("fetch", "all"):
        from .fetch import fetch

        fetch(region)
    if args.step in ("score", "all"):
        from .build import build

        build(region)
    if args.step in ("report", "all"):
        from .report import report

        report(region, top=args.top)
    if args.step in ("export", "all"):
        from .export import export

        export(region)
    if args.step == "all":
        from .tiles import tiles

        tiles()
    if args.step == "hpms":
        from .hpms import download, download_newer

        download(region)
        download_newer(region)
    if args.step == "overture":
        from .overture import download as overture_download

        overture_download(region)
    if args.step in ("surface", "review"):
        from . import review, surface

        sys.argv = [sys.argv[0], "--region", args.region]
        (surface if args.step == "surface" else review).main()


if __name__ == "__main__":
    main()
