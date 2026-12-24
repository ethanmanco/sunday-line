"""The names people know a road by, when the map has another one (plan 113).

    python -m pipeline nicknames

Two lists go into the search box's index, public/data/us/nicknames.json:

  nicknames  "Arkansas Dragon" for AR 123: pipeline/nicknames.json, kept by hand,
             each with the page it came from. Placed by the route number (or name)
             in the map's own name and the point where that piece starts, not by
             road ID, so a rebuild finds them again. "search_only": found by it,
             but the road's page keeps its own name (always so for a Byway).
  byways     "Trail Ridge Road Scenic Byway": the scenic byways OpenStreetMap puts
             our roads on, with nothing to keep by hand.

lib/roadNicks.json holds the few the app itself needs, road ID -> nickname: under
"title", the ones a road's page is headed with; under "part", the ones that cover
several roads ("Twisted Sisters"), named beside where the road is.

`tiles` runs this at the end of every merge. It prints each nickname whose piece
moved or is gone, to fix in pipeline/nicknames.json.
"""
from __future__ import annotations

import json
import math
import re
from pathlib import Path

from .files import write_text

REPO = Path(__file__).resolve().parents[1]
SOURCE = Path(__file__).with_name("nicknames.json")
APP = REPO / "lib" / "roadNicks.json"
US = REPO / "public" / "data" / "us"

# A piece's start may be this far from where the list has it, and is worth a look past the second.
FAR_MI = 5
MOVED_MI = 1
BYWAY_ROADS = 3
# Names for signs or mappers, not something anyone would look for.
DULL = re.compile(r"^(scenic (byway|route|us|county road|highway)\b.*|mibackroads.*|.*\bunsigned\b.*)$", re.I)


def miles(a, b) -> float:
    dx = (a[0] - b[0]) * 69.17 * math.cos(math.radians((a[1] + b[1]) / 2))
    return math.hypot(dx, (a[1] - b[1]) * 69.05)


def has_ref(name: str, ref: str) -> bool:
    """The route number (or road name) whole: "AR 23" isn't in "AR 230"."""
    return re.search(rf"(?<![A-Za-z0-9]){re.escape(ref)}(?![A-Za-z0-9])", name, re.I) is not None


def place(part: dict, rows: list[list]) -> tuple[list, float] | None:
    """The road a nickname's piece is now, and how far its start is from where the list has it."""
    near = [(miles(part["at"], (r[3], r[4])), -r[5], i) for i, r in enumerate(rows) if has_ref(r[1], part["ref"])]
    if not near or min(near)[0] > FAR_MI:
        return None
    d, _, i = min(near)
    return rows[i], d


def byway_name(name: str) -> str | None:
    """One name for a byway's branches and states, or None for one nobody would type."""
    name = re.sub(r"\s*\([^)]*\)", "", name.split(": ")[0]).strip()
    return None if len(name) < 5 or DULL.match(name) else name


def whole_title(parts: list[dict]) -> bool:
    """One road (it may change its number at a state line), not several roads under one name."""
    refs: dict[str, set] = {}
    for p in parts:
        refs.setdefault(p["st"], set()).add(p["ref"].lower())
    return all(len(r) == 1 for r in refs.values())


def build(nicks: list[dict], names: dict[str, list[list]], byways: dict[str, str]) -> tuple[dict, dict, list[str]]:
    """The search index, the app's own list, and what needs a look. `names`: each
    state's rows from its search file; `byways`: road ID -> its scenic byway."""
    notes: list[str] = []
    listed, title, part_of = [], {}, {}
    for n in nicks:
        rows, seen = [], set()
        for p in n["parts"]:
            got = place(p, names.get(p["st"], []))
            if not got:
                notes.append(f"{n['names'][0]}: no {p['ref']} in {p['st']} near {p['at']}")
                continue
            row, d = got
            if d > MOVED_MI:
                notes.append(f"{n['names'][0]}: {p['ref']} in {p['st']} now starts {d:.1f} mi away, near {row[2]}")
            if row[0] in seen:
                continue
            seen.add(row[0])
            rows.append([row[0], row[1], row[2], p["st"], *row[3:]])
        if not rows:
            continue
        listed.append({"names": n["names"], "roads": rows})
        if n.get("search_only") or "byway" in n["names"][0].lower():
            continue  # good for finding the road, no better a title than its own
        whole = whole_title(n["parts"])
        for r in rows:
            # The first nickname listed wins; a name for the road itself beats one it shares.
            if whole:
                title.setdefault(r[0], n["names"][0])
            else:
                part_of.setdefault(r[0], n["names"][0])
    known = {x.lower() for n in listed for x in n["names"]}
    by: dict[str, list] = {}
    for st, rows in names.items():
        for r in rows:
            name = byway_name(byways[r[0]]) if byways.get(r[0]) else None
            if name and name.lower() not in known and name.lower() not in r[1].lower():
                by.setdefault(name, []).append([r[0], r[1], r[2], st, *r[3:]])
    ways = [{"names": [name], "roads": sorted(rows, key=lambda r: -r[6])[:BYWAY_ROADS]} for name, rows in sorted(by.items())]
    app = {"title": dict(sorted(title.items())), "part": {k: v for k, v in sorted(part_of.items()) if k not in title}}
    return {"nicknames": listed, "byways": ways}, app, notes


def write(us: Path = US, app: Path = APP) -> None:
    names, byways = {}, {}
    for f in sorted((us / "cells").glob("*.json")):
        rows = json.loads(f.read_text(encoding="utf-8"))["roads"]
        if f.name.startswith("names-"):
            names[f.stem.removeprefix("names-")] = rows
        else:
            byways.update({r["id"]: r["scenery"]["byway"] for r in rows if (r.get("scenery") or {}).get("byway")})
    index, small, notes = build(json.loads(SOURCE.read_text(encoding="utf-8")), names, byways)
    write_text(us / "nicknames.json", json.dumps(index, separators=(",", ":"), ensure_ascii=False))
    write_text(app, json.dumps(small, separators=(",", ":"), ensure_ascii=False, indent=0) + "\n")
    print(f"nicknames.json: {len(index['nicknames'])} nicknames, {len(index['byways'])} byways; {len(small['title'])} road pages headed with one")
    for n in notes:
        print(f"  look: {n}")
