"""Data rules shared by the build and the tile merge (plan 12.4).

The merge applies them again, so states exported before a rule follow it too.
"""
from __future__ import annotations

import re

VENUE = re.compile(r"^next to an off-road or motor venue \(")
PARK = re.compile(r"^inside (.*) \(may charge entry\)$")


def no_fee_park(name: str, cfg: dict) -> bool:
    """A park (or forest) anyone can drive through without paying."""
    # "Chequamegon-Nicolet National Forest - Medford-Park Falls District" is not a park.
    return "national forest" in name.lower() or name in cfg["parks"]["no_entry_fee"]


def keep_reasons(reasons: list[str], maintained_by: str | None, cfg: dict) -> list[str]:
    """The reasons for leaving a road off the driver's list, without the ones that are wrong."""
    out = []
    for r in reasons:
        if VENUE.match(r) and maintained_by == "state":
            continue  # the rule is for roads inside off-road parks; a state highway passing one is a public road
        park = PARK.match(r)
        if park and no_fee_park(park.group(1), cfg):
            continue
        out.append(r)
    return out


def recategorize(road: dict, cfg: dict) -> bool:
    """Apply keep_reasons to an exported road. True if it changed."""
    kept = keep_reasons(road["excluded"], (road.get("pavement") or {}).get("maintained_by"), cfg)
    if kept == road["excluded"]:
        return False
    road["excluded"] = kept
    if not kept:
        road["category"] = "drivers"
    elif road["category"] != "gravel":
        road["category"] = "unsure" if all("needs a check" in r for r in kept) else "other"
    return True


# ---- Speed limits on National Park Service roads ----------------------------

OWNER_PARK_SERVICE = 66  # HPMS ownership code


def park_service_cap(name: str | None, owner: float | None, posted: bool, cfg: dict) -> float | None:
    """The highest limit a stretch can have, or None.

    Named parkways: the limit the Park Service publishes, over any other source
    unless `posted_wins` (North Carolina reports 55 mph to FHWA for the Blue
    Ridge Parkway, which is 45). Other Park Service roads with no posted limit:
    the default in federal rules (36 CFR 4.21).
    """
    ps = cfg["park_service"]
    for pw in ps["parkway"]:
        if name and name.lower().startswith(pw["name"].lower()) and not (posted and pw.get("posted_wins")):
            return float(pw["max_mph"])
    if owner == OWNER_PARK_SERVICE and not posted:
        return float(ps["default_mph"])
    return None
