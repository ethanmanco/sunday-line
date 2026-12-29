"""Data rules shared by the build and the tile merge (plan 12.4).

The merge applies them again, so states exported before a rule follow it too.
"""
from __future__ import annotations

import re

from .config import load_scoring

VENUE = re.compile(r"^next to an off-road or motor venue \(")
PARK = re.compile(r"^inside (.*) \(may charge entry\)$")


# Who keeps a road, when it's a public body: such a road is public wherever it runs.
PUBLIC = ("state", "county", "town", "city")


def no_fee_park(name: str, cfg: dict) -> bool:
    """A park (or forest) anyone can drive through without paying."""
    # "Chequamegon-Nicolet National Forest - Medford-Park Falls District" is not a park.
    return "national forest" in name.lower() or name in cfg["parks"]["no_entry_fee"]


def keep_reasons(reasons: list[str], maintained_by: str | None, cfg: dict) -> list[str]:
    """The reasons for leaving a road off the driver's list, without the ones that are wrong."""
    out = []
    for r in reasons:
        if VENUE.match(r) and maintained_by in PUBLIC:
            continue  # the rule is for roads inside off-road parks; a public road passing one is still public (plan 76)
        park = PARK.match(r)
        if park and no_fee_park(park.group(1), cfg):
            continue
        out.append(r)
    return out


SPEED = "speed limit under "
LOW_OVERALL = re.compile(r"^overall score under (\d+)$")
# The limits each road's share is recorded for, so a new minimum doesn't need a rebuild.
SHARE_MPH = (25, 30, 35, 40)


def speed_reason(share: dict, overall: float, cfg: dict, unit: str = "mph") -> str | None:
    """Why a road is too slow for the driver's list, or None. `share`: limit -> part of the road at least that fast."""
    cat = cfg["categories"]
    good = overall >= cat["slow_min_overall"]
    if share[cat["min_speed"]] < cat["good_min_speed_share" if good else "min_speed_share"]:
        return f"{SPEED}{cat['min_speed']} {unit}"
    if share[cat["slow_speed"]] < cat["min_speed_share"] and not good:
        return f"{SPEED}{cat['slow_speed']} {unit} and overall score under {cat['slow_min_overall']}"
    return None


# A road someone added has to be this long to be a driver's road (plan 130).
MIN_ADDED_MILES = 1.0


def not_drivers(*, share: dict, overall: float, paved: bool, pavement: float, pavement_measured: bool,
                miles: float, probably_gravel: bool, cfg: dict) -> list[str]:
    """Why a road scored on request isn't a driver's road, or [] if it is (plan 130).

    The build's main rules. It can't check the ones that need the full build's data
    (parks, bases, off-road venues, homes nearby), so the site admin's yes stands in for them.
    """
    cat = cfg["categories"]
    out = []
    if miles < MIN_ADDED_MILES:
        out.append(f"under {MIN_ADDED_MILES:g} mile long")
    slow = speed_reason(share, overall, cfg)
    if slow:
        out.append(slow)
    if not paved:
        out.append("gravel or dirt")
    elif probably_gravel:
        out.append(BACK_ROAD)
    elif pavement_measured and pavement < cat["min_pavement"]:
        out.append("rough pavement")
    if overall < cat["min_overall"]:
        out.append(f"overall score under {cat['min_overall']}")
    return out


def recategorize(road: dict, cfg: dict) -> bool:
    """Apply the current rules to an exported road. True if it changed. A person's check stands."""
    if road.get("checked"):
        return False
    kept = keep_reasons(road["excluded"], (road.get("pavement") or {}).get("maintained_by"), cfg)
    share = (road.get("speed") or {}).get("share")
    if share:
        slow = speed_reason({int(k): v for k, v in share.items()}, road["scores"]["overall"], cfg, road["speed"].get("units", "mph"))
        kept = ([slow] if slow else []) + [r for r in kept if not r.startswith(SPEED)]
    # Scenic v2 and the pavement rule change Overall after the build wrote this reason
    # (87 roads showed 30 or more and still said "under 30", found 2026-12-13).
    overall = (road.get("scores") or {}).get("overall")
    if overall is not None and overall >= cfg["categories"]["min_overall"]:
        kept = [r for r in kept if not LOW_OVERALL.match(r)]
    if kept == road["excluded"]:
        return False
    road["excluded"] = kept
    if not kept:
        road["category"] = "drivers"
    elif road["category"] != "gravel":
        road["category"] = "unsure" if all("needs a check" in r for r in kept) else "other"
    return True


# ---- Unknown pavement (plan 14.2, 2026-12-05) --------------------------------

NOT_CONFIRMED = ": pavement not confirmed (needs a check)"


def pavement_known(road: dict) -> bool:
    """Measured (federal data, members' ratings) or checked by a person."""
    return bool((road.get("pavement") or {}).get("measured")) or road.get("checked") in ("good", "rough")


def without_pavement(overall: float, pavement: float, ow: dict) -> float:
    """Overall with the Pavement weight left out, from an Overall that counted it."""
    total = sum(w for k, w in ow.items() if k != "combine" and isinstance(w, (int, float)))
    wp = ow.get("pavement", 0)
    return (overall * total - wp * pavement) / (total - wp)


def count_unmeasured(overall: float, ow: dict) -> float:
    """Overall with unmeasured pavement counted as `unmeasured_pavement`, from an
    Overall that left it out. It never raises a score (plan 75)."""
    at = ow.get("unmeasured_pavement")
    if not at or overall <= at[0]:
        return overall
    total = sum(w for k, w in ow.items() if k != "combine" and isinstance(w, (int, float)))
    wp = ow.get("pavement", 0)
    return (overall * (total - wp) + wp * at[0]) / total


def counts_unmeasured(version: str | None) -> bool:
    """Whether a build at this scoring version already counted unmeasured pavement (5.1 on)."""
    try:
        return tuple(int(x) for x in str(version).split("-")[0].split(".")) >= (5, 1)
    except ValueError:
        return False


def unmeasured_pavement(road: dict, version: str | None, cfg: dict) -> None:
    """Count unmeasured pavement in a road from an export built before 5.1. Run
    after unknown_pavement, once per export."""
    s = road["scores"]
    if s.get("pavement_known", 1) == 0 and not counts_unmeasured(version):
        s["overall"] = int(round(count_unmeasured(s["overall"], cfg["overall"])))


def unknown_pavement(road: dict, cfg: dict) -> bool:
    """Unknown pavement stops counting against a road (plan 14.2): what roads like
    it measure lowered quiet city and town streets (city drivers 3,724 to 483), so
    only evidence counts now. Its weight goes to the other scores, and "pavement
    not confirmed" no longer holds a road back (gravel-looking roads still wait).
    Applied to exports made before the rule; True if it changed the road."""
    s = road["scores"]
    if "pavement_known" in s:
        return False
    known = pavement_known(road)
    s["pavement_known"] = int(known)
    if known:
        return False
    s["overall"] = int(round(min(100.0, max(0.0, without_pavement(s["overall"], s["pavement"], cfg["overall"])))))
    kept = [e for e in road["excluded"] if not e.endswith(NOT_CONFIRMED)]
    if kept != road["excluded"]:
        road["excluded"] = kept
        if road["category"] == "unsure" and not road.get("checked"):
            road["category"] = "drivers" if not kept else "unsure" if all("needs a check" in e for e in kept) else "other"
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


# ---- Back roads (plan 20, 2026-12-17) ----------------------------------------
# No surface on the map, pavement nobody measured, and the kind of road that is
# usually gravel. Of roads whose surface IS on the map, these were 92% to 97%
# gravel, and in a blind look at aerial photos of 20 such roads from the state
# lists, 16 were dirt or gravel, none was paved and 4 couldn't be told. They wait
# in Needs a check, where a member's check or a person's verdict brings one back.

SHORT_M = load_scoring()["candidate"]["full_length_m"]


def is_short(r: dict) -> bool:
    """Under 3 km (1.9 miles). Such a road is worth finding near you, but a mile of
    good curves isn't a drive, so it stays out of the state pages, the zoomed-out
    map, and the top of the app's list (plan 76)."""
    return r["length_m"] < SHORT_M


def too_short(r: dict) -> bool:
    """A short road that isn't on the driver's list is left out of the data: there
    are as many of those as good ones, and nobody would miss them (plan 76)."""
    return is_short(r) and r["category"] != "drivers"


BACK_ROAD = "no surface on the map, and most roads like it are gravel (needs a check)"
# Forest Service and BLM road numbers ("FR 489.1", "FS 56", "BLM 2508", "Forest Route 25N23").
# Not a bare "Forest Road": that's a common street name in towns.
FOREST_ROAD = re.compile(
    r"\b(?:FR|FS|FSR|NF|NFSR|FDR|BLM|USFS)\b|\b(?:FR|FS)\d|\bforest (?:service )?(?:road|route) *#? *\d"
    r"|\bforest service road\b|\bforest route\b|\bnational forest\b",
    re.I,
)


def back_road(*, highway: str | None, maintained_by: str | None, untagged_share: float, pavement_measured: bool,
              homes_per_km: float | None, name: str | None, ref: str | None, cfg: dict) -> bool:
    """Probably gravel: a minor road with no surface on the map and no measured pavement
    that is a Forest Service or BLM road, has almost no buildings along it, or isn't in
    federal road data and has few. State roads never count. `homes_per_km` None: no
    building data, so only the road's number can say."""
    b = cfg["back_roads"]
    if untagged_share < 0.5 or pavement_measured or maintained_by == "state" or highway not in b["classes"]:
        return False
    if FOREST_ROAD.search(f"{name or ''} {ref or ''}"):
        return True
    if homes_per_km is None:
        return False
    if homes_per_km < b["homes_per_km"]:
        return True
    return maintained_by is None and homes_per_km < b["unlisted_homes_per_km"]
