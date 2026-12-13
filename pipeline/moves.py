"""Road IDs that changed between data releases (plan 11.81).

A road's ID comes from the OSM nodes at its two ends, so when a rebuild joins,
splits or trims a road (new road rules, OSM edits), its ID changes. Old links,
reviews, flags and spots would then point at nothing. Each release records
where every vanished road went: the new road that shares the most of its OSM
ways. The site redirects old links with this (moved.json), and the database
moves members' data across (supabase road_moves).

What people and the aerial photos said about a road is kept by its ID too. It
follows the road to its new ID only when the new road is mostly the same road
(`carried`): a rebuild often makes a road longer, and "gravel" for 3 km says
little about the 6 km it's now part of. The rest is listed for the owner
(`to_check`, shown by `python -m pipeline check --moved`).
"""

from __future__ import annotations

import json
import math
from collections import Counter
from pathlib import Path
from typing import Iterable

# The new road must hold at least this share of the old road's OSM ways.
MIN_SHARE = 0.3
# How much of the new road the old one has to cover for a verdict to follow it. The
# driver's list asks the same of a road's speed limit: it has to hold on 80%.
MOSTLY_SAME = 0.8
SAME_LINE_M = 25.0  # the same road drawn again: new map points, a simplified line

MOVED = Path(__file__).resolve().parents[1] / "public" / "data" / "us" / "moved.json"
# Old road ID -> [the road it became, how much of that road the old one covers].
# Written by `tiles`; commit it with the release.
COVER = Path(__file__).resolve().parent / "tables" / "moved_cover.json"


def find_moves(old: dict[str, list[int]], new: dict[str, list[int]], min_share: float = MIN_SHARE) -> dict[str, str]:
    """For each old road ID missing from `new`, the new road sharing the most of its ways."""
    by_way: dict[int, list[str]] = {}
    for rid, ways in new.items():
        for w in set(ways):
            by_way.setdefault(w, []).append(rid)
    out: dict[str, str] = {}
    for rid, ways in old.items():
        if rid in new:
            continue
        mine = set(ways)
        if not mine:
            continue
        votes: Counter[str] = Counter()
        for w in mine:
            for n in by_way.get(w, ()):
                votes[n] += 1
        if not votes:
            continue
        best, shared = max(votes.items(), key=lambda kv: (kv[1], kv[0]))
        if shared / len(mine) >= min_share:
            out[rid] = best
    return out


def merge_moves(earlier: dict[str, str], found: dict[str, str], live: set[str]) -> dict[str, str]:
    """Earlier moves plus new ones, each followed to a road that exists now. Moves that lead nowhere are dropped."""
    merged = {**earlier, **found}
    out: dict[str, str] = {}
    for a, b in merged.items():
        if a in live:
            continue
        hops = 0
        while b not in live and b in merged and hops < 20:
            b = merged[b]
            hops += 1
        if b in live:
            out[a] = b
    return out


def covers(old_line: str, new_line: str) -> float:
    """The share of the new road's length that runs along the old one (0 to 1)."""
    import numpy as np
    import shapely

    from .polyline import decode

    old, new = np.array(decode(old_line), float), np.array(decode(new_line), float)
    if len(old) < 2 or len(new) < 2:
        return 0.0
    # Meters around the new road; a road is short enough for a flat map.
    scale = np.array([111_320.0 * math.cos(math.radians(float(new[:, 1].mean()))), 111_320.0])
    a, b = shapely.LineString(old * scale), shapely.LineString(new * scale)
    return float(b.intersection(a.buffer(SAME_LINE_M)).length / b.length) if b.length else 0.0


def merge_covers(earlier: dict[str, list], found: dict[str, list], moved: dict[str, str]) -> dict[str, list]:
    """The share for each move in `moved`. When a road moved twice the shares are
    multiplied; a step nobody measured leaves the move out, so it's checked by hand."""
    out = {}
    for old, new in sorted(moved.items()):
        at, share, hops = old, 1.0, 0
        while at != new and hops < 20:
            step = found.get(at) or earlier.get(at)  # this release's step first
            if step is None:
                break
            at, share, hops = step[0], share * step[1], hops + 1
        if at == new:
            out[old] = [new, round(share, 3)]
    return out


def load_moves() -> tuple[dict[str, str], dict[str, list]]:
    """(old ID -> new ID, old ID -> [new ID, share]) of the last release."""
    moved, cover = (json.loads(p.read_text(encoding="utf-8")) if p.exists() else {} for p in (MOVED, COVER))
    return moved, cover


def carried(entries: dict, moves: tuple[dict, dict] | None = None) -> dict:
    """`entries` (by road ID), with what was said about a road under its old ID
    added under the new one when the new road is mostly the same. What was said
    about the new road itself always stands."""
    moved, cover = load_moves() if moves is None else moves
    out, best = dict(entries), {}
    for old in entries:
        new, (to, share) = moved.get(old), cover.get(old, (None, 0.0))
        if new and new == to and new not in entries and share >= MOSTLY_SAME and share > best.get(new, 0.0):
            out[new], best[new] = entries[old], share
    return out


def to_check(entries: dict, moves: tuple[dict, dict] | None = None) -> list[tuple[str, str, float | None]]:
    """(old ID, new ID, share or None if not measured) for what was said about roads
    that changed too much to carry it over, or whose change nobody measured."""
    moved, cover = load_moves() if moves is None else moves
    after = carried(entries, (moved, cover))
    out = []
    for old in entries:
        new = moved.get(old)
        if new and new not in after:
            to, share = cover.get(old, (None, None))
            out.append((old, new, share if to == new else None))
    return out


def roads_of(cell_files: Iterable[Path], skip: set[str] | None = None) -> dict[str, dict]:
    """Road ID -> its OSM ways and line, from road square files (leaving out IDs in `skip`)."""
    out: dict[str, dict] = {}
    for f in cell_files:
        if f.name.startswith("names-"):
            continue
        for r in json.loads(f.read_text(encoding="utf-8"))["roads"]:
            if skip is None or r["id"] not in skip:
                out[r["id"]] = {"ways": r.get("osm_way_ids") or [], "line": r["line"]}
    return out
