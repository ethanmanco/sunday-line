"""Roads that appear twice because two states' map extracts both reach past the border (plan 12.4).

A road cut short by one extract ends at a different point than in the other,
so the two copies get different IDs. Copies share OSM ways; one is dropped when
most of it lies on the other.
"""
from __future__ import annotations

import shapely

from .config import STATE_CODES

NAMES = {v.lower(): k for k, v in STATE_CODES.items()}
COVERED = 0.8        # this share of a road must lie on the other copy
NEAR_DEG = 0.0003    # about 30 m; lines are simplified to about 7 m
SIMILAR = 0.9        # lengths this close: keep the better-known copy


def known(road: dict, region: str) -> tuple:
    """Which copy knows more: one with a federal or state road record, then one in its own state."""
    return ((road.get("pavement") or {}).get("maintained_by") is not None, road.get("state") == NAMES.get(region))


def better(a: dict, b: dict, ra: str, rb: str) -> bool:
    """For two copies: is `a` the one to keep?"""
    ka, kb = known(a, ra), known(b, rb)
    if ka != kb:
        return ka > kb
    return a["scores"]["overall"] > b["scores"]["overall"]


def _covered(a, b) -> float:
    """The share of line `a` that lies on line `b`."""
    return a.intersection(b.buffer(NEAR_DEG)).length / a.length if a.length else 0.0


def border_copies(roads: dict[str, dict], region_of: dict[str, str], decode) -> dict[str, str]:
    """Road ID to drop -> the road that covers it."""
    by_way: dict[int, list[str]] = {}
    for rid, r in roads.items():
        for w in set(r.get("osm_way_ids") or []):
            by_way.setdefault(w, []).append(rid)
    pairs = set()
    for ids in by_way.values():
        for i, a in enumerate(ids):
            for b in ids[i + 1:]:
                if region_of[a] != region_of[b]:
                    pairs.add((min(a, b), max(a, b)))

    lines: dict[str, shapely.LineString] = {}

    def line(rid):
        if rid not in lines:
            lines[rid] = shapely.LineString(decode(roads[rid]["line"]))
        return lines[rid]

    def size(rid):
        return roads[rid]["length_m"]

    drop: dict[str, str] = {}
    # Longest pairs first, so a road is measured against the fullest copy.
    for a, b in sorted(pairs, key=lambda p: (-max(size(p[0]), size(p[1])), p)):
        if a in drop or b in drop:
            continue
        short, long = sorted((a, b), key=lambda i: (size(i), i))
        if _covered(line(short), line(long)) < COVERED:
            continue
        if (size(short) >= SIMILAR * size(long)
                and better(roads[short], roads[long], region_of[short], region_of[long])
                and _covered(line(long), line(short)) >= COVERED):
            short, long = long, short
        elif known(roads[short], region_of[short])[0] and not known(roads[long], region_of[long])[0]:
            continue  # the longer copy knows less; keep both rather than lose the record
        drop[short] = long
    # Follow chains (a -> b -> c) so every dropped road points at one that stays.
    for rid in drop:
        while drop[rid] in drop:
            drop[rid] = drop[drop[rid]]
    return drop
