"""Check the built files before they're merged or published.

    python -m pipeline check [--only de,ri] [--out E:/sunday-line-data/out]
    python -m pipeline check --write-manifest exports.sha256.json
    python -m pipeline check --against exports.sha256.json
    python -m pipeline check --release     (the merged files in public/data/us)
    python -m pipeline check --moved       (verdicts on roads whose ID changed)

Reads every state's export.json, one at a time, and lists what can't be right:
scores outside 0 to 100, an Overall that doesn't follow from its parts, a line
whose length doesn't fit, repeated IDs, a state built without Overture. Damage
from bad memory or a bad disk often trips one of these; not always, so the
manifest is there too.

The manifest holds each export's SHA-256. --against compares with it: a file that
changed with no build in between was damaged or edited. Only --write-manifest
writes anything, and only to the file named.
"""
from __future__ import annotations

import hashlib
import json
import math
from pathlib import Path

from .build import overall_score
from .config import DATA_DIR, REPO, REVIEW_DIR, load_scoring
from .files import write_text
from .polyline import decode

US = REPO / "public" / "data" / "us"
PARTS = ("twisty", "speed", "pavement", "flow", "elevation", "scenic", "quiet", "surface")
CATEGORIES = ("drivers", "gravel", "unsure", "other")
MPH = (1, 85)  # a few roads are mapped at 1 to 4 mph: a mistake in OpenStreetMap, not damage here
SHOWN = 10  # problems printed per state


def _read(p: Path):
    return json.loads(p.read_text(encoding="utf-8"))


def overall_range(s: dict, ow: dict) -> tuple[float, float]:
    """The lowest and highest Overall the rounded parts allow. Every part raises
    Overall, so the ends of each part's rounding give the ends of the range."""
    ends = []
    for d in (-0.5, 0.5):
        f = {k: min(100.0, s[k] + d if k == "quiet" else max(0.0, s[k] + d)) for k in PARTS}
        ends.append(min(100.0, max(0.0, overall_score({**f, "pavement_known": s.get("pavement_known", 1)}, ow))))
    return ends[0], ends[1]


def road_problems(r: dict, cfg: dict) -> list[str]:
    """What can't be right about one exported road."""
    out = []
    s = r["scores"]
    for k in ("overall", *PARTS):
        v = s.get(k)
        # Quiet goes below zero on the busiest roads; the merge lifts it to 0 (12.9).
        low = -100 if k == "quiet" else 0
        if not isinstance(v, (int, float)) or isinstance(v, bool) or not math.isfinite(v) or not low <= v <= 100:
            out.append(f"{k} is {v!r}")
    if not out:
        lo, hi = overall_range(s, cfg["overall"])
        # Scenic v2 moves a rounded Overall by a rounded step, so a little more either way.
        if not lo - 1.5 <= s["overall"] <= hi + 1.5:
            out.append(f"overall is {s['overall']}, but its parts give {lo:.0f} to {hi:.0f}")
    if r["category"] not in CATEGORIES:
        out.append(f"category is {r['category']!r}")
    elif r["category"] == "drivers" and r["excluded"]:
        out.append(f"on the driver's list with reasons against it: {'; '.join(r['excluded'])}")
    elif r["category"] in ("unsure", "other") and not r["excluded"]:
        out.append(f"category {r['category']} with no reason given")
    sp = r["speed"]
    if sp.get("units") == "mph" and not (MPH[0] <= sp["min"] <= sp["max"] <= MPH[1]):
        out.append(f"speed limit {sp['min']} to {sp['max']}")
    try:
        line = decode(r["line"])
    except (IndexError, ValueError):
        line = []
    if len(line) < 2:
        return [*out, "no line"]
    for end, at in ((r["start"], line[0]), (r["end"], line[-1])):
        if abs(end[0] - at[0]) > 2e-4 or abs(end[1] - at[1]) > 2e-4:
            out.append("the line doesn't start and end where the road does")
            break
    k = math.cos(math.radians(line[0][1]))
    long = sum(math.hypot((b[0] - a[0]) * k, b[1] - a[1]) for a, b in zip(line, line[1:])) * 111_320
    # The line is simplified, so it can be a little shorter than the road, never much longer.
    if not 0.85 * r["length_m"] - 100 <= long <= 1.05 * r["length_m"] + 100:
        out.append(f"the line is {long:.0f} m, the road {r['length_m']} m")
    b = r.get("bins")
    if b and abs(sum(b["d"]) - r["length_m"]) > 0.02 * r["length_m"] + 50:
        out.append(f"its sections add up to {sum(b['d']):.0f} m, the road is {r['length_m']} m")
    return out


def export_problems(data: dict, cfg: dict) -> list[str]:
    out, seen = [], {}
    if not data.get("roads"):
        out.append("no roads")
    if data.get("scoring_version") != cfg["version"]:
        out.append(f"scored by version {data.get('scoring_version')}; the code is at {cfg['version']}")
    for r in data.get("roads", []):
        try:
            # Two roads between the same two junctions share an ID (about one a state); the merge
            # keeps the better one. The same line twice is something else.
            if seen.setdefault(r["id"], r) is not r and seen[r["id"]]["line"] == r["line"]:
                out.append(f"{r['id']}: twice in the file")
            out += [f"{r['id']} ({r.get('name')}): {p}" for p in road_problems(r, cfg)]
        except (KeyError, TypeError, ValueError, AttributeError) as e:
            out.append(f"{r.get('id') if isinstance(r, dict) else r!r}: can't be read ({type(e).__name__}: {e})")
    return out


def content_hash(data: dict) -> str:
    """An export without the day it was made, so two builds can be compared."""
    rest = {k: v for k, v in data.items() if k != "generated"}
    return hashlib.sha256(json.dumps(rest, sort_keys=True, separators=(",", ":")).encode()).hexdigest()


def differing_roads(a: dict, b: dict) -> list[str]:
    x, y = ({r["id"]: r for r in d["roads"]} for d in (a, b))
    return sorted(i for i in {*x, *y} if x.get(i) != y.get(i))


def check_exports(out: Path, only: list[str] | None = None, manifest: Path | None = None, against: Path | None = None) -> bool:
    cfg = load_scoring()
    was = _read(against)["exports"] if against else {}
    files = [f for f in sorted(out.glob("*/export.json")) if not only or f.parent.name in only]
    missing = sorted(set(only or was) - {f.parent.name for f in files})
    good, made = bool(files) and not missing, {}
    if not files:
        print(f"no exports in {out}")
    if missing:
        print(f"no export for: {', '.join(missing)}")
    for f in files:
        st = f.parent.name
        raw = f.read_bytes()
        sha = hashlib.sha256(raw).hexdigest()
        try:
            data = json.loads(raw)
            problems = export_problems(data, cfg)
        except (ValueError, AttributeError) as e:
            data, problems = {}, [f"the file can't be read ({e})"]
        run = f.with_name("run.json")
        if run.exists() and _read(run).get("overture") is False:
            problems.append("built without Overture buildings")
        if against and st not in was:
            problems.append("not in the manifest")
        elif against and was[st]["sha256"] != sha:
            problems.append("not the file the manifest was made from")
        made[st] = {"sha256": sha, "roads": len(data.get("roads", []))}
        print(f"{st}: {made[st]['roads']} roads, {f'{len(problems)} problems' if problems else 'fine'}", flush=True)
        for p in problems[:SHOWN]:
            print(f"    {p}")
        good = good and not problems
    if manifest and good:
        write_text(manifest, json.dumps({"exports": made}, indent=1))
        print(f"manifest of {len(made)} exports written to {manifest}")
    elif manifest:
        print("no manifest written: fix the problems first")
    return good


def release_problems(us: Path = US) -> list[str]:
    """What's wrong with the merged files: above all, squares from one merge with the
    index of another, which a merge stopped half way leaves behind."""
    try:
        index, cells_of, moved = _read(us / "index.json"), _read(us / "road-cells.json"), _read(us / "moved.json")
    except (OSError, ValueError) as e:
        return [f"can't read the small files: {e}"]
    out, found, names = [], {}, set()
    for f in sorted((us / "cells").glob("*.json")):
        try:
            rows = _read(f)["roads"]
            if f.name.startswith("names-"):
                names.update(r[0] for r in rows)
                continue
            found[f.stem] = len(rows)
            wrong = sum(1 for r in rows if cells_of.get(r["id"]) != f.stem)
        except (ValueError, KeyError, TypeError, IndexError) as e:
            out.append(f"{f.name} can't be read ({e})")
            continue
        if wrong:
            out.append(f"{f.name}: {wrong} roads that road-cells.json doesn't put there")
    if (us / "map").exists():
        # The map's own squares (plan 67) hold the same roads, in two files each.
        bad = []
        for key in sorted({*found, *(f.stem.removesuffix("-other") for f in (us / "map").glob("*.json"))}):
            try:
                rows = [r for name in (key, f"{key}-other") for r in _read(us / "map" / f"{name}.json")["roads"]]
                same = len(rows) == found.get(key) and all(cells_of.get(r["id"]) == key for r in rows)
            except (OSError, ValueError, KeyError, TypeError):
                same = False
            if not same:
                bad.append(key)
        if bad:
            out.append(f"{len(bad)} map squares don't match the full ones ({', '.join(bad[:5])}); run python -m pipeline map-squares")
    want = index.get("cells", {})
    off = sorted(k for k in {*want, *found} if want.get(k) != found.get(k))
    if off:
        out.append(f"{len(off)} squares don't hold what index.json says ({', '.join(off[:5])})")
    if not sum(found.values()) == len(cells_of) == index.get("roads"):
        out.append(f"{sum(found.values())} roads in the squares, {len(cells_of)} in road-cells.json, {index.get('roads')} in index.json")
    if names != set(cells_of):
        out.append(f"the search names miss or add {len(names ^ set(cells_of))} roads")
    lost = sum(1 for a, b in moved.items() if a in cells_of or b not in cells_of)
    if lost:
        out.append(f"{lost} old road links lead nowhere")
    return out


# Where each kind of note is in `inputs.people`.
PEOPLE = {"verdict": (0,), "accepted check": (3,), "members' reports": (1, 2)}
PHOTOS = "aerial photos"


def _notes(scores_file: Path | None) -> dict[str, dict]:
    """Everything said about a road, by kind and the road ID it was said about."""
    from . import members

    vpath = REVIEW_DIR / "verdicts.json"
    scores_file = scores_file or DATA_DIR / "raw" / "naip" / "gravel_scores.json"
    photos = _read(scores_file) if scores_file.exists() else {}
    left_out = set(photos.get("short", []))  # short roads the note takes out of the data (plan 76)
    return {
        "verdict": {k: v.get("verdict") for k, v in (_read(vpath) if vpath.exists() else {}).items()},
        "accepted check": {k: ", ".join(v) for k, v in members.load_checks().items()},
        "members' reports": dict(members.load()),
        PHOTOS: {k: v for k, v in photos.get("scores", {}).items() if k not in left_out},
    }


def _in_words(kind: str, said) -> str:
    if kind == PHOTOS:
        return f"gravel {said:.0%}"
    return "(limit or pavement)" if kind == "members' reports" else str(said)


def _release_road(rid: str, cells_of: dict, seen: dict) -> dict | None:
    """A road of the merged files, reading its square once."""
    cell = cells_of.get(rid)
    if cell is None:
        return None
    if cell not in seen:
        seen[cell] = {r["id"]: r for r in _read(US / "cells" / f"{cell}.json")["roads"]}
    return seen[cell].get(rid)


def moved_report(scores_file: Path | None = None) -> dict[str, list[dict]]:
    """What people or the photos said about roads whose ID changed:

    check    the road changed too much to carry it over, or is gone
    waiting  it carries over, but the merged files were built before that was known
    in       it carried over and the merged files have it
    """
    from . import inputs, moves
    from .photos import CUT, REASON, flag

    cells_of = _read(US / "road-cells.json") if (US / "road-cells.json").exists() else {}
    where = moves.load_moves()
    now, release, seen = inputs.people(), inputs.release_people(), {}
    out: dict[str, list[dict]] = {"check": [], "waiting": [], "in": []}
    for kind, entries in _notes(scores_file).items():
        worth = lambda old: kind != PHOTOS or entries[old] >= CUT  # noqa: B023, E731 - used before the next kind

        def row(old: str, new: str | None, **more) -> dict:
            road = _release_road(new, cells_of, seen) or {}
            return {"old": old, "new": new, "name": road.get("name"), "state": road.get("state"), "kind": kind,  # noqa: B023
                    "said": _in_words(kind, entries[old]), **more}  # noqa: B023

        for old, new, of_new, of_old in moves.to_check(entries, where):
            if worth(old):
                out["check"].append(row(old, new, of_new=of_new, of_old=of_old))
        # No new road shares enough of it to call it moved: split into many pieces, or gone from the map.
        for old in entries if cells_of else ():
            if old not in cells_of and old not in where[0] and worth(old):
                out["check"].append(row(old, None, of_new=None, of_old=None))
        for old, new in moves.follows(entries, where).items():
            if not worth(old):
                continue
            if kind == PHOTOS:
                # The same rule `photos apply` uses, on a copy: would it flag this road, and is it flagged?
                road = json.loads(json.dumps(_release_road(new, cells_of, seen) or {"id": new, "excluded": [], "category": "other"}))
                had = REASON in road["excluded"]
                flag({"roads": [road]}, {new: entries[old]})
                if not had and REASON not in road["excluded"]:
                    continue  # measured, checked or already off the list: the note changes nothing
                out["in" if had else "waiting"].append(row(old, new))
                continue
            want, has = now.get(new, [None] * 4), release.get(new, [None] * 4)
            if any(want[i] for i in PEOPLE[kind]):  # one member's report alone settles nothing
                out["in" if all(want[i] == has[i] for i in PEOPLE[kind]) else "waiting"].append(row(old, new))
    return out


def not_in_release(scores_file: Path | None, out: Path) -> tuple[list[dict], list[str]]:
    """The notes a road's new ID is still missing, and the states to build again for
    them. The photo notes need no build: `photos apply` puts them on."""
    from . import inputs

    rows = moved_report(scores_file)["waiting"]
    ids = {r["new"] for r in rows if r["kind"] != PHOTOS}
    states = [f.parent.name for f in sorted(out.glob("*/export.json")) if ids & set(inputs.built_with(f).get("roads", []))]
    return rows, states


def line_for(r: dict) -> str:
    return f"{r['old']} -> {r['new'] or 'no one road'}  {r['name'] or 'unnamed'} ({r['state'] or 'no state'}): {r['kind']} {r['said']}"


def print_moved() -> None:
    rows = moved_report()
    print(f"{len(rows['in'])} notes carried over to a road's new ID and are in public/data/us.")
    print(f"{len(rows['waiting'])} carried over but aren't in public/data/us yet. Verdicts, checks and members' reports need their "
          "state built again (run_states.py does that by itself); photo notes need `photos apply`. Then tiles.")
    for r in rows["waiting"]:
        print(f"  {line_for(r)}")
    print(f"{len(rows['check'])} on roads that changed too much to carry over. To settle one, add a verdict under the new ID "
          "in data/review/verdicts.json.")
    for r in rows["check"]:
        if r["new"] is None:
            print(f"  {line_for(r)}; no road today holds enough of it")
        elif r["of_new"] is None:
            print(f"  {line_for(r)}; how much they share wasn't measured")
        else:
            split = "; look at the roads next to it too" if r["of_old"] < 0.8 else ""
            print(f"  {line_for(r)}; the old road is {r['of_new']:.0%} of the new one, the new one {r['of_old']:.0%} of the old{split}")


def main(args) -> int:
    if args.moved:
        print_moved()
        return 0
    if args.release:
        problems = release_problems()
        for p in problems:
            print(f"  {p}")
        print("public/data/us: " + (f"{len(problems)} problems" if problems else "fine"))
        return 1 if problems else 0
    good = check_exports(args.out or DATA_DIR / "out", args.only.split(",") if args.only else None,
                         args.write_manifest, args.against)
    return 0 if good else 1
