"""Combine every processed state into the files the web app reads.

    python -m pipeline tiles

Reads data/out/<region>/export.json for every region that has one and writes
public/data/us/:

  index.json        which 1-degree squares have roads, plus the data's extent
  top.json          the top 2 roads per square, light (whole-country view)
  blocks/<lat>_<lon>.json  the top roads per square in each 5-degree block, light (region view)
  cells/<lat>_<lon>.json   every road in that square, in full (zoomed in)
  road-cells.json   road ID -> square, so a shared road link finds its file
  road-names/<xx>.json  road ID -> name, one file per first two characters of the ID
  moved.json        old road ID -> the road it became, after a rebuild changed it (11.81)
  states.json       each state's top driver's roads, light, for the state pages
  nicknames.json    the names people know roads by, and scenic byways, for the search box

The app loads only the squares in view, so the whole country never has to
download at once. A road belongs to the square holding the middle of its
bounding box. Roads near state lines can appear in two state extracts; the
copy that knows more wins (pipeline/borders.py).

Everything is written to a folder beside public/data/us first and moved in at
the end, so a merge that stops part way leaves the last release whole. It used
to delete the squares before writing moved.json, and running it again after a
stop lost every old road link.
"""
from __future__ import annotations

import json
import math
import os
import shutil
from datetime import date
from pathlib import Path
from typing import Iterable

from . import inputs, moves, polyline
from .config import DATA_DIR, STATE_CODES
from .files import write_text

REPO = Path(__file__).resolve().parents[1]
OUT = DATA_DIR / "out"
DEST = REPO / "public" / "data" / "us"

# Per square, the roads that show when zoomed out (region view, then whole country).
BLOCK = {"drivers": 6, "scenic": 1, "gravel": 1}
TOP = {"drivers": 2}
# Driver's roads per state on the state pages (/best-driving-roads/<state>).
STATE_TOP = 25
OVERVIEW_FIELDS = ("id", "name", "ref", "near", "state", "status", "category", "excluded", "length_m", "clearance", "one_way", "scores", "speed", "start", "end", "bbox")
# Fields that only made sense for one region.
DROP = ("home_mi",)
# Parts of `scenery` only the Scenic score reads.
BUILD_SCENERY = ("tags", "built", "protected")
# The parts of `pavement` the app shows. The rest is already in `why` and the score.
APP_PAVEMENT = ("why", "traffic_aadt")


def cell_key(road: dict) -> str:
    w, s, e, n = road["bbox"]
    return f"{math.floor((s + n) / 2)}_{math.floor((w + e) / 2)}"


def _thin(coords: list[tuple[float, float]], keep: int = 12) -> list[tuple[float, float]]:
    """Every nth point (plus the ends): plenty for a zoomed-out map."""
    if len(coords) <= keep:
        return coords
    step = (len(coords) - 1) / (keep - 1)
    return [coords[round(i * step)] for i in range(keep)]


def _short(r: dict) -> dict:
    """The fields the map, the list and the top of a road's page read."""
    short = {k: r[k] for k in OVERVIEW_FIELDS if k in r}
    sp = r.get("speed") or {}
    short["speed"] = {k: sp.get(k) for k in ("min", "max", "units", "source")}
    # Vehicles a day, for the Low traffic order (plan 174). Left out with no count.
    count = (r.get("pavement") or {}).get("traffic_aadt")
    if count is not None:
        short["traffic"] = count
    # Squares published before `trim` still have the old formulas' scores and Surface.
    # Quiet only counts when part of a road is scored, from the full square.
    short["scores"] = {k: v for k, v in r["scores"].items() if not k.endswith("_v1") and k not in ("surface", "quiet")}
    return short


def _whole(o):
    """13.0 as 13: the same number to the app, two characters shorter."""
    if isinstance(o, float):
        return int(o) if o.is_integer() else o
    if isinstance(o, list):
        return [_whole(x) for x in o]
    return {k: _whole(v) for k, v in o.items()} if isinstance(o, dict) else o


def trim(r: dict) -> None:
    """Take out what only the build reads, once the rules have run: how much of a road
    the curves hold under each speed, and the old formulas' scores. The app never used
    them, and a published road shouldn't carry worked-out speeds. The squares have to fit
    in GitHub Pages' 1 GB with the films, so scenery a road has none of is left out too,
    and whole numbers are written without ".0"."""
    (r.get("speed") or {}).pop("share", None)
    if r.get("pavement"):
        measured = {"measured": True} if r["pavement"].get("measured") else {}  # `check --moved` asks (photos.flag)
        r["pavement"] = {k: r["pavement"].get(k) for k in APP_PAVEMENT} | measured
    if not r.get("checked"):
        r.pop("checked", None)
    if r.get("scenery"):
        r["scenery"] = {k: v for k, v in r["scenery"].items() if v and k not in BUILD_SCENERY}
    for k in ("bins", "scenery"):
        if r.get(k):
            r[k] = _whole(r[k])
    r["scores"] = {k: v for k, v in r["scores"].items() if not k.endswith("_v1") and k != "surface"}


def write_map_squares(key: str, roads: list[dict], dest: Path) -> None:
    """A square for the map (plan 67): every road with its whole line, but only the
    short fields, about a quarter of the full square's download. The roads left out
    of every list but Scenic and All go in a file of their own, loaded for those.
    Both files are always written, so a missing one means the data is older."""
    for name, keep in ((key, False), (f"{key}-other", True)):
        rows = [{**_short(r), "line": r["line"]} for r in roads if (r["category"] == "other") == keep]
        (dest / f"{name}.json").write_text(json.dumps({"roads": rows}, separators=(",", ":")), encoding="utf-8")


def map_squares_from_cells() -> None:
    """The map's squares from the full ones already in public/data/us/cells, for a
    release built before them (python -m pipeline map-squares)."""
    files = sorted(p for p in (DEST / "cells").glob("*.json") if not p.name.startswith("names-"))
    if not files:
        raise SystemExit("No road squares in public/data/us/cells. Run tiles first.")
    new = DEST / "map.new"
    shutil.rmtree(new, ignore_errors=True)
    new.mkdir()
    for f in files:
        write_map_squares(f.stem, json.loads(f.read_text(encoding="utf-8"))["roads"], new)
    shutil.rmtree(DEST / "map", ignore_errors=True)
    os.replace(new, DEST / "map")
    size = sum(p.stat().st_size for p in (DEST / "map").glob("*.json")) / 1e6
    print(f"{len(files)} map squares, {size:.0f} MB")


def _light(r: dict, key: str) -> dict:
    """A road with just what the map and the list need; the full road loads on tap."""
    light = _short(r)
    light["line"] = polyline.encode(_thin(polyline.decode(r["line"])))
    light["cell"] = key
    light["light"] = True
    return light


def write_top_gravel(dest: Path = DEST) -> int:
    """The best gravel road of each square for the whole-country list (plan 96),
    from the blocks already written there: top.json holds only driver's roads. A
    file of its own, so only people who pick Gravel download it."""
    roads = [r for f in sorted((dest / "blocks").glob("*.json")) for r in json.loads(f.read_text(encoding="utf-8"))["roads"] if r["category"] == "gravel"]
    write_text(dest / "top-gravel.json", json.dumps({"roads": roads}, separators=(",", ":")))
    return len(roads)


def write_top_bounties(dest: Path = DEST, each: int = 2) -> int:
    """The best bounties of each square, for the list when the map is too far out
    to load squares (plan 100). Blocks hold none, so these come from the map's
    squares already written there. Its own file too, like Gravel's."""
    roads = []
    for f in sorted((dest / "map").glob("*.json")):
        if f.stem.endswith("-other") or f.name.startswith("names-"):
            continue
        rows = [r for r in json.loads(f.read_text(encoding="utf-8"))["roads"] if r["category"] == "unsure"]
        rows.sort(key=lambda r: (-r["scores"]["overall"], r["id"]))
        roads += [_light(r, f.stem) for r in rows[:each]]
    write_text(dest / "top-bounties.json", json.dumps({"roads": roads}, separators=(",", ":")))
    return len(roads)


def place_unplaced(roads: Iterable[dict], region_of: dict[str, str]) -> list[dict]:
    """Roads with no state take the state of their run, but only from a state's
    run that gave none of its roads a state. That run's outline was broken: the
    December 2026 data has no state on any New York road, so New York had no
    state page (plan 57). In a run whose outline worked, a road with no state
    really is over the border and stays out. region_of: road ID -> the run's
    folder name (ny)."""
    names = {code.lower(): name for name, code in STATE_CODES.items()}
    roads = list(roads)
    placed = {region_of.get(r["id"]) for r in roads if r.get("state")}
    out = []
    for r in roads:
        run = region_of.get(r["id"])
        if not r.get("state") and run in names and run not in placed:
            r = {**r, "state": names[run]}
        out.append(r)
    return out


def state_tops(roads: Iterable[dict], keep: int = STATE_TOP, region_of: dict[str, str] | None = None) -> dict:
    """Each state's best driver's roads, for the state pages: how many driver's
    roads the state has, and the top ones by Overall (then Twisty, then ID, so a
    tie always comes out the same). Roads with no state (over the border) are
    left out, unless their whole run had none (place_unplaced). Roads under 3 km
    count, but aren't among the top ones (plan 76)."""
    from .rules import is_short

    if region_of is not None:
        roads = place_unplaced(roads, region_of)
    by: dict[str, list[dict]] = {}
    for r in roads:
        if r["category"] == "drivers" and r.get("state"):
            by.setdefault(r["state"], []).append(r)
    out = {}
    for st in sorted(by):
        rs = sorted((r for r in by[st] if not is_short(r)), key=lambda r: (-r["scores"]["overall"], -r["scores"]["twisty"], r["id"]))
        out[st] = {"drivers": len(by[st]), "roads": [_light(r, cell_key(r)) for r in rs[:keep]]}
    return out


def write_state_tops(roads: Iterable[dict], generated: str, dest: Path | None = None,
                     region_of: dict[str, str] | None = None) -> int:
    """Writes states.json; returns how many states it has."""
    states = state_tops(roads, region_of=region_of)
    write_text((dest or DEST) / "states.json", json.dumps({"generated": generated, "states": states}, separators=(",", ":")))
    return len(states)


def state_tops_from_cells() -> None:
    """states.json from the road squares already in public/data/us/cells, for a
    release built before the state pages (python -m pipeline state-tops)."""
    files = sorted(p for p in (DEST / "cells").glob("*.json") if not p.name.startswith("names-"))
    if not files:
        raise SystemExit("No road squares in public/data/us/cells. Run tiles first.")
    roads = (r for f in files for r in json.loads(f.read_text(encoding="utf-8"))["roads"])
    generated = json.loads((DEST / "index.json").read_text(encoding="utf-8"))["generated"]
    print(f"states.json: {write_state_tops(roads, generated, region_of=runs_from_names(DEST / 'cells'))} states")


def runs_from_names(cells: Path) -> dict[str, str]:
    """Road ID -> the run it came from (ny), read back from the search files
    (cells/names-NY.json), which tiles writes one per run."""
    out = {}
    for p in sorted(cells.glob("names-*.json")):
        run = p.stem.removeprefix("names-").lower()
        for row in json.loads(p.read_text(encoding="utf-8"))["roads"]:
            out[row[0]] = run
    return out


def _stretch_model() -> dict:
    """The constants the app needs to score a stretch of a road the same way
    the pipeline scores the whole road (docs/plan.md 11.26)."""
    from .config import load_scoring

    cfg = load_scoring()
    d = cfg["drive"]
    return {
        "reference": {k: d["reference"][k] for k in ("mean_lat_g", "braking_ms_per_km", "transitions_per_km")},
        "twisty_mix": {k: d["twisty_mix"][k] for k in ("cornering", "braking", "transitions")},
        "track_ratio_scale": d["track_ratio_scale"],
        "speed": {k: d["speed"][k] for k in ("fit_zero", "fit_full")},
        "elevation_scale": cfg["elevation"]["scale"],
        "overall": dict(cfg["overall"]),
    }


def low_overall(r: dict, min_overall: float) -> bool:
    """A driver's road scoring under the minimum Overall moves to All (11.35).
    Applied here too, so exports built before the rule follow it. A road a
    person checked as good stays."""
    return r["category"] == "drivers" and r["scores"]["overall"] < min_overall and r.get("checked") != "good"


def check_not_shrinking(regions: list[str], roads: int, last: dict | None = None) -> None:
    """Stops before anything is replaced when these exports would drop a region
    or a quarter of the roads the last release had: most likely the wrong data
    folder (SUNDAY_LINE_DATA not set reads the repo's small test folder, which
    happened 2026-12-03). SUNDAY_LINE_ALLOW_SHRINK=1 allows it on purpose."""
    if last is None:
        path = DEST / "index.json"
        last = json.loads(path.read_text(encoding="utf-8")) if path.exists() else {}
    if os.environ.get("SUNDAY_LINE_ALLOW_SHRINK") == "1" or not last:
        return
    missing = sorted(set(last.get("regions", [])) - set(regions))
    fewer = roads < 0.75 * last.get("roads", 0)
    if missing or fewer:
        raise SystemExit(
            f"Stopped before changing public/data/us: reading {OUT}, which has {len(regions)} region(s) and "
            f"{roads} roads; the last release had {len(last.get('regions', []))} and {last.get('roads')}"
            + (f" (missing: {', '.join(missing[:10])}{'...' if len(missing) > 10 else ''})" if missing else "")
            + ". Is SUNDAY_LINE_DATA set? If this is on purpose, set SUNDAY_LINE_ALLOW_SHRINK=1."
        )


def one_version(versions: dict[str, list[str]]) -> str | None:
    """The scoring version of the whole release ({version: regions}). Scores from
    two versions can't be compared, and the release carries one label and one set of
    formulas for stretches, so a mix stops here: it's what a rebuild that failed
    part way leaves. SUNDAY_LINE_ALLOW_MIXED=1 merges them anyway, labeled as a mix."""
    if len(versions) <= 1:
        return next(iter(versions), None)
    if os.environ.get("SUNDAY_LINE_ALLOW_MIXED") == "1":
        return "mixed: " + ", ".join(sorted(versions))
    raise SystemExit(
        "Stopped before changing public/data/us: these exports were scored by different versions. "
        + "; ".join(f"{v}: {', '.join(rs[:10])}{f' and {len(rs) - 10} more' if len(rs) > 10 else ''}" for v, rs in sorted(versions.items()))
        + ". Build the older ones again, or set SUNDAY_LINE_ALLOW_MIXED=1 if this is on purpose."
    )


# In this order. moved.json goes first: if the rest doesn't make it, the next merge
# still knows where the old roads went. index.json goes last: it says what the rest holds.
RELEASE = ("moved.json", "cells", "map", "far", "blocks", "road-names", "top.json", "top-gravel.json", "top-bounties.json", "road-cells.json", "states.json", "index.json")


def swap_in(new: Path, dest: Path) -> None:
    """Move a finished release into place, one quick rename at a time."""
    old = new / "old"
    old.mkdir()
    for name in RELEASE:
        if (new / name).is_dir():
            # Windows can't rename over a folder, so the old one steps aside first. If a
            # program has a file in it open, this fails and the old folder stays.
            if (dest / name).exists():
                os.replace(dest / name, old / name)
            try:
                os.replace(new / name, dest / name)
            except OSError:
                if (old / name).exists():
                    os.replace(old / name, dest / name)
                raise
        else:
            os.replace(new / name, dest / name)


def tiles() -> None:
    from .config import load_scoring

    from .borders import better, border_copies
    from .busy import mark_down
    from .rules import is_short, recategorize, too_short, unknown_pavement, unmeasured_pavement

    cfg = load_scoring()
    min_overall = cfg["categories"]["min_overall"]
    exports = sorted(OUT.glob("*/export.json"))
    if not exports:
        raise SystemExit("No data/out/<region>/export.json files yet. Run export for a region first.")
    best: dict[str, dict] = {}
    region_of: dict[str, str] = {}
    said: dict[str, dict] = {}  # region -> what people said that its export was built with
    regions, licenses = [], set()
    versions: dict[str, list[str]] = {}
    relabeled = short_out = busy = 0
    for f in exports:
        data = json.loads(f.read_text(encoding="utf-8"))
        regions.append(f.parent.name)
        said[f.parent.name] = inputs.built_with(f).get("people", {})
        if data["roads"]:
            versions.setdefault(str(data.get("scoring_version") or "unknown"), []).append(f.parent.name)
        licenses.add(data.get("license", ""))
        for r in data["roads"]:
            for k in DROP:
                r.pop(k, None)
            # 81 busy roads came out a little below zero (12.9).
            r["scores"]["quiet"] = max(0, r["scores"]["quiet"])
            unknown_pavement(r, cfg)  # before the rules that read Overall
            unmeasured_pavement(r, data.get("scoring_version"), cfg)
            busy += mark_down(r)
            relabeled += recategorize(r, cfg)
            if low_overall(r, min_overall):
                r["category"] = "other"
                r["excluded"] = [*r["excluded"], f"overall score under {min_overall}"]
            if too_short(r):  # off the driver's list since the export: a photo note, a new rule
                short_out += 1
                continue
            old = best.get(r["id"])
            if old is None or better(r, old, f.parent.name, region_of[r["id"]]):
                best[r["id"]] = r
                region_of[r["id"]] = f.parent.name

    version = one_version(versions)
    if version is not None and version != cfg["version"]:
        print(f"Note: the exports are version {version} but scoring.toml is {cfg['version']}; stretch scores use scoring.toml.")
    check_not_shrinking(regions, len(best))
    copies = border_copies(best, region_of, polyline.decode)
    for rid in copies:
        del best[rid]
    for r in best.values():
        trim(r)
    print(f"{len(copies)} border copies dropped; {relabeled} roads relabeled by the current rules; {short_out} short roads off the driver's list left out; "
          f"{busy} marked down for heavy traffic or constant stops")

    cells: dict[str, list[dict]] = {}
    for r in best.values():
        cells.setdefault(cell_key(r), []).append(r)

    new = DEST.with_name(f"{DEST.name}.new")
    shutil.rmtree(new, ignore_errors=True)  # left by a merge that stopped
    (new / "cells").mkdir(parents=True)
    (new / "map").mkdir()
    # Roads in the last release that aren't in this one: find where they went (11.81).
    gone = moves.roads_of(sorted((DEST / "cells").glob("*.json")), skip=set(best))
    moved_file = DEST / "moved.json"
    earlier = json.loads(moved_file.read_text(encoding="utf-8")) if moved_file.exists() else {}
    found = moves.find_moves({i: g["ways"] for i, g in gone.items()}, {i: r.get("osm_way_ids") or [] for i, r in best.items()})
    found.update({a: b for a, b in copies.items() if a in gone})
    moved = moves.merge_moves(earlier, found, set(best))
    print(f"{len(gone)} roads left since the last release; {len(found)} matched to a new road; {len(moved)} old IDs redirect")
    # How much of each new road the old one was, so verdicts follow only where it's mostly the same road.
    cover_before = json.loads(moves.COVER.read_text(encoding="utf-8")) if moves.COVER.exists() else {}
    cover_found = {a: [b, *moves.covers(gone[a]["line"], best[b]["line"])] for a, b in found.items() if b in best}
    cover = moves.merge_covers(cover_before, cover_found, moved)
    blocks: dict[str, list[dict]] = {}
    top, road_cells, counts = [], {}, {}
    w = s = math.inf
    e = n = -math.inf
    for key, roads in sorted(cells.items()):
        roads.sort(key=lambda r: -r["scores"]["overall"])
        (new / "cells" / f"{key}.json").write_text(json.dumps({"roads": roads}, separators=(",", ":")), encoding="utf-8")
        write_map_squares(key, roads, new / "map")
        counts[key] = len(roads)
        for r in roads:
            road_cells[r["id"]] = key
            bw, bs, be, bn = r["bbox"]
            w, s, e, n = min(w, bw), min(s, bs), max(e, be), max(n, bn)
        lat, lon = (int(x) for x in key.split("_"))
        block = f"{lat // 5 * 5}_{lon // 5 * 5}"
        taken: dict[str, int] = {}
        for r in roads:
            c = r["category"]
            if is_short(r) or taken.get(c, 0) >= BLOCK.get(c, 0):
                continue
            light = _light(r, key)
            blocks.setdefault(block, []).append(light)
            if taken.get(c, 0) < TOP.get(c, 0):
                top.append(light)
            taken[c] = taken.get(c, 0) + 1

    from .far import write_far

    write_far(new / "map", new / "far")

    (new / "blocks").mkdir()
    for b, roads in blocks.items():
        (new / "blocks" / f"{b}.json").write_text(json.dumps({"roads": roads}, separators=(",", ":")), encoding="utf-8")
    (new / "top.json").write_text(json.dumps({"roads": top}, separators=(",", ":")), encoding="utf-8")
    write_top_gravel(new)
    write_top_bounties(new)
    (new / "road-cells.json").write_text(json.dumps(road_cells, separators=(",", ":")), encoding="utf-8")
    write_text(new / "moved.json", json.dumps(dict(sorted(moved.items())), separators=(",", ":")))
    _names(best, region_of, road_cells, new / "cells")
    road_names({rid: r["name"] for rid, r in best.items()}, new / "road-names")
    write_state_tops(best.values(), date.today().isoformat(), new, region_of)
    index = {
        "version": 1,
        "generated": date.today().isoformat(),
        "scoring_version": version,
        "license": " ".join(sorted(x for x in licenses if x)),
        "units": "imperial",
        "regions": regions,
        "bbox": [round(w, 4), round(s, 4), round(e, 4), round(n, 4)],
        "roads": len(best),
        "cells": counts,
        "blocks": sorted(blocks),
        "stretch": _stretch_model(),
    }
    write_text(new / "index.json", json.dumps(index, separators=(",", ":")))
    write_text(moves.COVER, json.dumps(cover, separators=(",", ":"), indent=0))
    DEST.mkdir(parents=True, exist_ok=True)
    swap_in(new, DEST)
    # After the swap: a stop before this only makes a note look missing, never there when it isn't.
    has = {rid: said[region_of[rid]][rid] for rid in sorted(best) if rid in said[region_of[rid]]}
    write_text(inputs.RELEASE_PEOPLE, json.dumps(has, separators=(",", ":"), indent=0))
    (DEST / "overview.json").unlink(missing_ok=True)
    shutil.rmtree(new, ignore_errors=True)
    from . import nicknames

    nicknames.write(DEST, nicknames.APP)
    size = sum(p.stat().st_size for p in DEST.rglob("*.json")) / 1e6
    print(f"{len(best)} roads in {len(cells)} squares from {len(regions)} region(s); top {len(top)}, blocks {len(blocks)}; {size:.1f} MB")


def road_names(names: dict[str, str], dest: Path) -> None:
    """Road names for lists that only need the name (12.8): 256 small files in
    the site itself, so the server never loads a whole square for a name."""
    by: dict[str, dict[str, str]] = {f"{i:02x}": {} for i in range(256)}
    for rid, name in sorted(names.items()):
        by[rid[:2]][rid] = name
    dest.mkdir(parents=True, exist_ok=True)
    for two, rows in by.items():
        (dest / f"{two}.json").write_text(json.dumps(rows, separators=(",", ":")), encoding="utf-8")


def _names(best: dict[str, dict], region_of: dict[str, str], road_cells: dict[str, str], dest: Path) -> None:
    """Road names for the search box (11.79), one file per state next to the
    squares (published with them to GitHub Pages): [id, name, near, lng, lat,
    overall, square, and the map's other names for it if any]. The app loads only the states it needs and searches on
    the device."""
    by: dict[str, list] = {}
    for rid, r in best.items():
        lng, lat = r["start"]
        by.setdefault(region_of[rid].upper(), []).append(
            [rid, r["name"], r.get("near") or "", round(lng, 4), round(lat, 4), r["scores"]["overall"], road_cells[rid], *([r["also"]] if r.get("also") else [])]
        )
    for st, rows in by.items():
        rows.sort(key=lambda x: -x[5])
        (dest / f"names-{st}.json").write_text(json.dumps({"roads": rows}, separators=(",", ":")), encoding="utf-8")


if __name__ == "__main__":
    tiles()
