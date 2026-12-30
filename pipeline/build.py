"""Find and score candidate roads for a region.

Writes data/out/<region>/candidates.geojson and candidates.csv.
"""
from __future__ import annotations

import csv
import functools
import hashlib
import json
import math
import os
import pickle
import re
import time
from collections import Counter
from pathlib import Path

import numpy as np
import shapely
import shapely.prepared
from pyproj import Transformer
from shapely.strtree import STRtree

from . import geometry as g
from . import checked_limits
from .chains import build_chains, is_oneway, one_way_track, road_key
from .config import DATA_DIR, REVIEW_DIR, Region, load_scoring
from .dem import Dem
from .files import replace_when_done, write_text
from .landcover import Landcover
from . import drive
from .fetch import osm_paths
from . import hpms
from . import overture
from . import rules
from .osm_read import read_extracts
from . import members as member_reports
from . import moves
from .pavement import pavement_score
from .land_roads import LandRoads, admit, high_clearance
from .limits import LimitIndex, enabled as limits_on
from .signs import SignIndex
from .surveys import SurveyIndex, enabled as surveys_on
from .score_parts import (CLASS_ESTIMATES, MOSTLY, elevation_score, fhwa_limit, junction_weight, mostly_state_kept, pick_sections, same_way,
                          quiet_from_traffic, road_rank, smoothed_climb, stop_counts)

KMH_PER_MPH = 1.609344

END_REACH_M = 400.0  # a road's end is cut where the curves stop, so the junction can be a little off it

# Bump when the OSM reader keeps different ways, so old caches are not reused.
OSM_CACHE_VERSION = 6  # 3: road size per junction arm (plan 14.4); 4: military bases (plan 64); 5: named tracks (plan 175); 6: other names (plan 177)

# City street types (11.33). With no posted limit they get the city default
# below, never a state's rural highway default.
CITY_CLASSES = ("residential", "living_street", "service")
# HPMS owner codes, as the speed estimates group them.
OWNER_GROUP = {1: "state", 2: "county", 3: "city", 4: "city"}


# ---------- helpers ----------------------------------------------------------

def utm_epsg(lon: float, lat: float) -> int:
    zone = int((lon + 180) // 6) + 1
    return (32600 if lat >= 0 else 32700) + zone


# Faster than this is a typing mistake on the map ("300 mph"): the only higher
# limit in the country is a Texas toll motorway, which is never scored.
TOP_MPH = 80


def parse_maxspeed(value: str | None, imperial: bool) -> list[float]:
    """Return posted speeds in the region's units. Bare numbers are km/h (OSM rule).
    One over TOP_MPH is left out, so the road counts as not posted there."""
    if not value:
        return []
    out = []
    for part in value.split(";"):
        m = re.match(r"^\s*(\d+(?:\.\d+)?)\s*(mph|km/h|kmh|kph)?\s*$", part.strip(), re.I)
        if not m:
            continue
        v = float(m.group(1))
        mph = (m.group(2) or "").lower() == "mph"
        kmh = v * KMH_PER_MPH if mph else v
        if round(kmh / KMH_PER_MPH) > TOP_MPH:
            continue
        out.append(round(kmh / KMH_PER_MPH) if imperial else round(kmh))
    return out


def surface_score(tags: dict, highway: str, cfg: dict) -> tuple[float, str]:
    s = tags.get("surface")
    if s is None:
        if highway == "unclassified":
            return cfg["untagged_minor"], "untagged"
        return cfg["untagged_major"], "untagged"
    if s in cfg["paved_values"]:
        return cfg["paved"], "paved"
    return cfg["unpaved"], "unpaved"


def quiet_score(tags: dict, highway: str, cfg: dict) -> float:
    v = cfg.get(highway, 50)
    try:
        if int(tags.get("lanes", "2").split(";")[0]) > 2:
            v -= cfg["more_than_two_lanes_penalty"]
    except ValueError:
        pass
    return float(v)


# County, parish, township and forest road numbers ("CR 38", "FR 995", "FS 106",
# "CSAH 5"). Without a state pattern these used to count as state routes, and in
# Arkansas they took the interstates' 75 mph.
LOCAL_REF = re.compile(r"^(C ?R|COUNTY|CH|CTH|CSAH|FR|FS|FSR|NFD|NFSR|NF|SFC|PR|TR|TWP|T|MG|RD)\.?[ -]?\d", re.I)
NUMBERED_REF = r"^[A-Za-z][A-Za-z.]*[ -]?\d"  # a lettered route number ("US 71", "AR 7", "M-22"), not a bare "758"


def is_numbered(tags: dict, sd: dict | None) -> bool:
    ref = tags.get("ref", "").split(";")[0].strip()
    if not (sd and ref):
        return False
    if "numbered_ref" in sd:
        return bool(re.match(sd["numbered_ref"], ref))
    return bool(re.match(NUMBERED_REF, ref)) and not LOCAL_REF.match(ref)


STATE_ROUTE_PREFIXES = ("FM", "RM", "SH", "TX", "US", "LA", "AR", "SR", "I", "IH")
STATE_ROUTE_REF = re.compile(r"^(FM|RM|SH|TX|US|LA|AR|SR|I|IH)[ -]?\d")


def state_route_ref(codes=()) -> re.Pattern:
    """Route numbers that mark a state- or US-kept road; adds the region's own state codes (e.g. "MO 7")."""
    prefixes = list(STATE_ROUTE_PREFIXES) + [c for c in codes if c not in STATE_ROUTE_PREFIXES]
    return re.compile(r"^(" + "|".join(prefixes) + r")[ -]?\d")


# Reasons for accepted road checks; must match CHECK_REASON in lib/roadData.ts.
CHECK_REASONS = {
    "gravel": "gravel or dirt (members flagged it, checked)",
    "private": "private or no entry (members flagged it, checked)",
    "closed": "closed or doesn't go through (members flagged it, checked)",
    "rough": "poor pavement (members flagged it, checked)",
}

VERDICT_REASONS = {
    "gravel": "gravel or dirt (checked by a person)",
    "neighborhood": "runs through a neighborhood (checked by a person)",
    "offroad": "off-road, park, or private (checked by a person)",
    "slow": "too slow (checked by a person)",
    "rough": "rough or poorly kept pavement (checked by a person)",
}


def drop_second_halves(pieces: list, ways: dict, within_m: float = 150.0) -> list:
    """Keep one half of each divided highway (11.33).

    Interstates and expressways are mapped as two one-way halves a few dozen
    meters apart, so both halves pass the curvature check. Of two one-way
    pieces with the same route number or name that run alongside each other,
    keep the curvier one.
    """
    def oneway_share(ch, oa, ob):
        seg = ch.seg_way[oa:ob]
        return float(np.mean([is_oneway(ways[int(w)]) for w in seg])) if len(seg) else 0.0

    order = sorted(range(len(pieces)), key=lambda i: -pieces[i][6])
    kept_by_key: dict = {}
    drop = set()
    for i in order:
        ch, xy, cum, oa, ob, length, wc = pieces[i]
        if oneway_share(ch, oa, ob) < 0.5:
            continue
        w = ways[int(ch.seg_way[oa])]
        key = road_key(w["tags"], w["highway"])
        line = shapely.LineString(xy[oa : ob + 1])
        if any(line.intersection(b).length >= 0.6 * line.length for b in kept_by_key.get(key, [])):
            drop.add(i)
            continue
        kept_by_key.setdefault(key, []).append(line.buffer(within_m))
    return [p for i, p in enumerate(pieces) if i not in drop]


def roads_at(pieces: list, ways: dict, reach_m: float) -> dict[int, list[int]]:
    """Node -> named ways there, for the nodes within reach of the pieces' ends."""
    wanted = set()
    for ch, _, cum, oa, ob, *_ in pieces:
        for end in (oa, ob):
            wanted.update(int(n) for n in ch.nodes[np.abs(cum - cum[end]) <= reach_m])
    named = [wid for wid, w in ways.items() if w["tags"].get("ref") or w["tags"].get("name")]
    if not named or not wanted:
        return {}
    nodes = np.concatenate([ways[wid]["nodes"] for wid in named])
    owner = np.repeat(np.array(named, dtype=np.int64), [len(ways[wid]["nodes"]) for wid in named])
    hit = np.isin(nodes, np.fromiter(wanted, dtype=np.int64, count=len(wanted)))
    out: dict[int, list[int]] = {}
    for n, w in zip(nodes[hit].tolist(), owner[hit].tolist()):
        out.setdefault(n, []).append(w)
    return out


def met_at(ch, cum: np.ndarray, end: int, at: dict[int, list[int]], ways: dict, own: set[str], reach_m: float) -> str | None:
    """The road met at one end: the closest one along the road within reach, by its number or name (plan 177)."""
    away = np.abs(cum - cum[end])
    for i in sorted(np.flatnonzero(away <= reach_m).tolist(), key=lambda i: away[i]):
        found = []
        for wid in at.get(int(ch.nodes[i]), []):
            tags = ways[wid]["tags"]
            called = {x.strip() for x in (*tags.get("ref", "").split(";"), tags.get("name", "")) if x.strip()}
            if called and not called & own:
                ref = tags.get("ref", "").split(";")[0].strip()
                found.append((not ref, ref or tags["name"].strip()))
        if found:
            return min(found)[1]  # a numbered road before a named one
    return None


def other_names(tags_len: list[tuple[dict, float]], shown: set[str]) -> list[str]:
    """Names the map also gives at least a third of the road, longest first, for the search (plan 177)."""
    total, by = sum(L for _, L in tags_len), Counter()
    for tags, L in tags_len:
        for x in {x.strip() for k in ("alt_name", "loc_name", "old_name") for x in tags.get(k, "").split(";")}:
            by[x] += L
    known = {s.lower() for s in shown}
    return [n for n, L in by.most_common() if 3 <= len(n) <= 60 and L >= total / 3 and n.lower() not in known][:3]


def counted_speed(twisty: float, speed: float, ow: dict) -> float:
    """The Speed that counts in Overall (plan 14.9): on a very twisty road at least
    slope x (Twisty - from), so a low limit the curves call for doesn't sink it."""
    fl = ow.get("speed_floor")
    return max(speed, fl[1] * (twisty - fl[0])) if fl else speed


def overall_score(f: dict, ow: dict) -> float:
    """Weighted overall score.

    With combine = "geometric", Twisty and Speed share one weight through their
    geometric mean, so a road has to be good at both: a twisty road you must
    crawl through, or a fast road with no corners, can't coast on one of them.
    """
    skip = {"combine", "twisty", "speed"} | ({"pavement"} if f.get("pavement_known", 1) == 0 else set())
    speed = counted_speed(f["twisty"], f["speed"], ow)
    if ow.get("combine") == "geometric":
        core = (ow["twisty"] + ow["speed"]) * float(np.sqrt(f["twisty"] * speed))
    else:
        core = ow["twisty"] * f["twisty"] + ow["speed"] * speed
    others = [k for k, w in ow.items() if k not in skip and isinstance(w, (int, float))]
    rest = sum(ow[k] * f[k] for k in others)
    overall = (core + rest) / (ow["twisty"] + ow["speed"] + sum(ow[k] for k in others))
    return rules.count_unmeasured(overall, ow) if "pavement" in skip else overall


@functools.lru_cache(maxsize=1)
def typical_local_limits() -> dict:
    """pipeline/tables/typical_limits.json (scripts/typical_limits.py)."""
    return json.loads((Path(__file__).parent / "tables" / "typical_limits.json").read_text(encoding="utf-8"))


def typical_local_limit(state: str | None, owner: str, highway: str) -> float | None:
    """The typical posted limit on county, city or park roads like this one: in
    the state, else nationally. A park road with neither falls back to county roads.

    A park road is never guessed below the typical park limit (owner|*): the
    posted park roads of the minor classes are mostly campground and picnic loops
    posted 15 to 25, not the long forest and refuge roads a guess is for.

    Park roads use the national park numbers only: a state has 25 to 420 km of
    posted park road, and its numbers swing from 6 to 70 mph (Tennessee's 20 put
    the Cherohala forest roads under the driver's-road floor)."""
    t = typical_local_limits()
    tables = (t["national"],) if owner == "park" else (t["states"].get(state or "", {}), t["national"])
    for table in tables:
        cls, any_ = table.get(f"{owner}|{highway}"), table.get(f"{owner}|*")
        if owner == "park" and cls and any_:
            return float(max(cls[0], any_[0]))
        hit = cls or any_
        if hit:
            return float(hit[0])
    return typical_local_limit(state, "county", highway) if owner == "park" else None


@functools.lru_cache(maxsize=1)
def curve_limits() -> dict:
    """pipeline/tables/curve_limits.json (scripts/curve_limits.py)."""
    return json.loads((Path(__file__).parent / "tables" / "curve_limits.json").read_text(encoding="utf-8"))


@functools.lru_cache(maxsize=1)
def state_road_guesses() -> dict:
    """[state_road_guesses] in scoring.toml: state -> road class -> mph (plan 173)."""
    return load_scoring().get("state_road_guesses", {})


CURVE_FLOOR_MPH = 25  # no guess below the residential default


def curve_limit(pace_mph: float, group: str, t: dict | None = None) -> float | None:
    """The most a guessed limit can be on a road whose curves allow this pace
    (plan 14.8): what three in four roads with those curves are posted at or
    below, interpolated between 5 mph pace steps. None when the curves don't
    hold the pace down (the last step's middle or faster). `group` is "state"
    or "local" (county or city)."""
    t = t or curve_limits()
    step = t["step_mph"]
    pts = sorted((int(k.split("|")[1]) + step / 2, v[0]) for k, v in t["table"].items() if k.startswith(group + "|"))
    if not pts or pace_mph >= pts[-1][0]:
        return None
    xs, ys = zip(*pts)
    v = float(np.interp(pace_mph, xs, ys))
    return float(max(CURVE_FLOOR_MPH, 5 * round(v / 5)))


def default_limit(tags: dict, highway: str, sd: dict | None, state: str | None,
                  typical: dict, region: Region, owner: str | None = None) -> tuple[float, str]:
    """Best guess for a road with no posted limit in OpenStreetMap.

    Numbered state and US routes: the limit most similar routes in the same
    state are posted at in OpenStreetMap (state DOTs usually post these below
    the legal maximum). County and city roads (13.27): the limit roads like
    them in the state are typically posted at; the legal default (55 in
    Louisiana) sat about 20 mph above the signs on Louisiana's parish roads.
    `owner` is "state", "county", "city", or "park" (no federal data, inside a
    park or other protected land: 14.10); None: not known, treated as county.
    """
    if highway in CITY_CLASSES:
        return region.speed_estimates.get(highway, CLASS_ESTIMATES[highway]), "estimated"
    if sd and owner not in ("county", "city") and is_numbered(tags, sd):
        t = typical.get((state, highway)) or typical.get((state, "*"))
        if t:
            return t, "estimated"
        return sd["numbered"], "state_default"
    if owner != "state" and (region is None or region.units == "imperial"):
        t = typical_local_limit(state, owner or "county", highway)
        if t:
            return t, "estimated"
    if sd:
        return sd["unnumbered"], "state_default"
    return region.speed_estimates.get(highway, CLASS_ESTIMATES.get(highway, 35)), "estimated"


def guess_limit(tags: dict, highway: str, *, ownership, route_ref: re.Pattern, kept_by_state: bool, in_town: bool,
                in_park: bool, sd: dict | None, state: str | None, typical: dict, region: Region) -> tuple[float, str, str | None]:
    """The guess for a stretch nobody posts a limit for: (limit, source, curve group).

    The build and the on-request scorer both call this, so a road gets the same
    guess either way (they had drifted apart, found 2026-12-13). The curve group
    ("state" or "local") says which curve table can lower the guess (14.8); None
    for city streets, which keep their city default.

    `ownership` is the federal owner code, or None when federal data doesn't say.
    Then a US or state route number, or a road the state keeps for most of its
    length (`kept_by_state`), counts as the state's. On divided highways the
    federal line can sit 13 to 30 m away on the other side, so Tennessee's US 321
    found no owner and was guessed like a county road, at 35.
    """
    # A rural road mapped as residential gets the rural default, not 25 mph.
    # So does a dirt track a forest or park keeps up (plan 175).
    cls = "unclassified" if highway == "track" or (highway == "residential" and not in_town) else highway
    own = OWNER_GROUP.get(int(ownership)) if ownership is not None else None
    if ownership is None:
        refs = [r.strip() for r in (tags.get("ref") or "").split(";")]
        if kept_by_state or any(route_ref.match(r) for r in refs):
            own = "state"
    if own is None and in_park:
        own = "park"
    limit, source = default_limit(tags, cls, sd, state, typical, region, own)
    if cls in CITY_CLASSES:
        return limit, source, None
    numbered = own in (None, "park") and sd is not None and is_numbered(tags, sd)
    if own == "state" or numbered:
        # Where roads like ours are posted lower than the state's routes as a whole (plan 173).
        lower = state_road_guesses().get(state or "", {}).get(cls)
        if lower is not None and limit > lower:
            limit, source = float(lower), "estimated"
    return limit, source, "state" if own == "state" or numbered else "local"


FREEWAY_CLASSES = ("motorway", "motorway_link", "trunk", "trunk_link")


def outline_holds_most(outline, points, share: float = 0.5) -> bool:
    """Whether a state's outline holds at least `share` of the points (the
    towns in that state's own extract). An outline can be built from a broken
    border and hold almost none of the state: New York's did, and every New
    York road came out with no state, so New York had no state page (plan 57).
    With no points to judge by, the outline is kept."""
    if not points:
        return True
    inside = sum(1 for lon, lat in points if outline.contains(shapely.Point(lon, lat)))
    return inside >= share * len(points)


def typical_numbered_limits(osm, state_of, sd_all: dict, imperial: bool, min_km: float = 20) -> dict:
    """Most common posted limit on numbered routes, per state and road class (length weighted)."""
    from collections import defaultdict
    acc = defaultdict(Counter)
    for way in osm.ways.values():
        tags = way["tags"]
        speeds = parse_maxspeed(tags.get("maxspeed"), imperial)
        if not speeds:
            continue
        lon, lat = way["lonlat"][len(way["lonlat"]) // 2]
        state = state_of(lon, lat)
        if not is_numbered(tags, sd_all.get(state)):
            continue
        ll = way["lonlat"]
        # A degree of longitude shrinks toward the poles (94.5 km held only near 32 degrees north).
        km = float(np.hypot(np.diff(ll[:, 0]) * 111.32 * math.cos(math.radians(lat)), np.diff(ll[:, 1]) * 111.3).sum())
        acc[(state, way["highway"])][min(speeds)] += km
        if way["highway"] not in FREEWAY_CLASSES:  # a county-class road never takes an interstate's limit
            acc[(state, "*")][min(speeds)] += km
    return {k: c.most_common(1)[0][0] for k, c in acc.items() if sum(c.values()) >= min_km}


TYPICAL_NUMBERED = Path(__file__).parent / "tables" / "typical_numbered.json"


def typical_numbered_table(path: Path = TYPICAL_NUMBERED) -> dict:
    """typical_numbered_limits from the last builds, in the same shape, for the
    on-request scorer, which sees one road and can't work it out. Written by
    scripts/typical_numbered.py. Without the file: empty, and a numbered route
    falls back to the state's legal default."""
    if not path.exists():
        return {}
    states = json.loads(path.read_text(encoding="utf-8"))["states"]
    return {(st, cls): mph for st, classes in states.items() for cls, mph in classes.items()}


def count_in_sorted(values: np.ndarray, ordered: np.ndarray) -> int:
    """How many of `values` are in `ordered` (sorted, no repeats).

    Same count as np.isin(values, ordered).sum(), but np.isin goes through all of
    `ordered` every time. With a state's millions of driveway points and
    thousands of roads, that was 90% of a build.
    """
    if not len(ordered):
        return 0
    pos = np.minimum(np.searchsorted(ordered, values), len(ordered) - 1)
    return int((ordered[pos] == values).sum())


def resample(xy: np.ndarray, cum: np.ndarray, every: float) -> tuple[np.ndarray, np.ndarray]:
    total = cum[-1]
    n = max(2, int(total // every) + 1)
    d = np.linspace(0, total, n)
    x = np.interp(d, cum, xy[:, 0])
    y = np.interp(d, cum, xy[:, 1])
    return d, np.column_stack([x, y])


# ---------- main ---------------------------------------------------------------

def osm_cache_path(region: Region):
    # The box and states decide which ways are read, so a change to either is a new cache.
    key = hashlib.sha1(json.dumps([list(region.bbox), sorted(region.states)]).encode()).hexdigest()[:8]
    return DATA_DIR / "cache" / f"osm_{region.slug}_v{OSM_CACHE_VERSION}_{key}.pkl"


def load_osm(region: Region):
    cache = osm_cache_path(region)
    sources = osm_paths(region)
    newest = max(p.stat().st_mtime for p in sources)
    if cache.exists() and cache.stat().st_mtime > newest:
        with cache.open("rb") as f:
            return pickle.load(f)
    data = read_extracts(sources, region.bbox, DATA_DIR / "tmp", states=tuple(region.states))
    cache.parent.mkdir(parents=True, exist_ok=True)
    with replace_when_done(cache, "wb") as f:
        pickle.dump(data, f, protocol=pickle.HIGHEST_PROTOCOL)
    return data


def build(region: Region) -> list[dict]:
    t0 = time.time()
    cfg = load_scoring()
    imperial = region.units == "imperial"
    osm = load_osm(region)
    print(f"osm loaded: {len(osm.ways)} ways ({time.time() - t0:.0f}s)")

    cx = (region.bbox[0] + region.bbox[2]) / 2
    cy = (region.bbox[1] + region.bbox[3]) / 2
    epsg = utm_epsg(cx, cy)
    fwd = Transformer.from_crs(4326, epsg, always_xy=True)
    inv = Transformer.from_crs(epsg, 4326, always_xy=True)

    def proj(lonlat: np.ndarray) -> np.ndarray:
        x, y = fwd.transform(lonlat[:, 0], lonlat[:, 1])
        return np.column_stack([x, y])

    # Dirt roads the map calls tracks, where a forest or park keeps them for the public (plan 175).
    land_roads = LandRoads(region.bbox, fwd, cfg["land_roads"]["park_roads"])
    let_in = admit(osm, land_roads, proj, cfg["surface"]["paved_values"])
    print(f"tracks let in: {let_in['forest']} forest, {let_in['park']} park, of {len(osm.tracks)}")

    way_xy = {}

    def xy_of(wid):
        if wid not in way_xy:
            way_xy[wid] = proj(osm.ways[wid]["lonlat"])
        return way_xy[wid]

    chains = build_chains(osm.ways, xy_of)
    print(f"chains: {len(chains)} ({time.time() - t0:.0f}s)")

    # Node degree among drivable roads, for junction counting.
    refs = np.frombuffer(osm.drivable_refs, dtype=np.int64)
    order = np.argsort(refs, kind="stable")
    arm_rank = np.frombuffer(osm.drivable_rank, dtype=np.int8)[order]
    uniq, first_arm, counts = np.unique(refs[order], return_index=True, return_counts=True)

    def other_rank(node: int, own: tuple[int, int]) -> int:
        """The biggest road meeting this one at a node, leaving out its own two arms."""
        p = int(np.searchsorted(uniq, node))
        arms = list(arm_rank[first_arm[p]:first_arm[p] + counts[p]])
        for r in own:
            if r in arms:
                arms.remove(r)
        return int(max(arms)) if arms else min(own)

    def degree(nodes: np.ndarray) -> np.ndarray:
        pos = np.searchsorted(uniq, nodes)
        pos = np.clip(pos, 0, len(uniq) - 1)
        found = uniq[pos] == nodes
        return np.where(found, counts[pos], 0)

    c_cand = cfg["candidate"]
    bands = cfg["curvature"]["bands"]
    pieces = []
    for ch in chains:
        if len(ch.nodes) < 3:
            continue
        xy = proj(ch.lonlat)
        cum = g.cumulative(xy)
        if cum[-1] < c_cand["min_length_m"]:
            continue
        dpos, lens, w, radii, turn = g.curvature_profile(xy, c_cand, bands)
        for a, b in g.split_at_straights(lens, w, c_cand["straight_split_m"]):
            # Map the piece back to the nearest original mapped points.
            oa = int(np.clip(np.searchsorted(cum, dpos[a], side="right") - 1, 0, len(cum) - 2))
            ob = int(np.clip(np.searchsorted(cum, dpos[b], side="left"), oa + 1, len(cum) - 1))
            length = float(cum[ob] - cum[oa])
            wc = float((lens[a:b] * w[a:b]).sum())
            if length < c_cand["min_length_m"] or wc < c_cand["min_weighted_curve_m"]:
                continue
            pieces.append((ch, xy, cum, oa, ob, length, wc))
    print(f"pieces passing curvature: {len(pieces)} ({time.time() - t0:.0f}s)")
    pieces = drop_second_halves(pieces, osm.ways)
    print(f"pieces after dropping second halves of divided highways: {len(pieces)}")

    # Scenery indexes in projected meters.
    def to_proj(geom):
        return shapely.transform(geom, lambda c: proj(c))

    trees = {}
    for kind in ("forest", "water", "wetland", "protected"):
        geoms = [to_proj(geom) for (k, _), geom in osm.scenery.items() if k == kind]
        if kind == "water":
            geoms += [to_proj(line) for line in osm.rivers.values()]
        trees[kind] = STRtree(geoms) if geoms else None
        print(f"  scenery {kind}: {len(geoms)} shapes")

    places = list(osm.places.values())
    place_xy = proj(np.array([[p[2], p[3]] for p in places])) if places else np.zeros((0, 2))
    # Regions without a home point (per-state runs) skip home_mi.
    home_xy = proj(np.array([region.home]))[0] if region.home else None

    state_geoms = {name: shapely.prepared.prep(geom) for name, geom in osm.states.items()}
    # In a one-state run, an outline that misses most of the state's own towns
    # is broken: treat it as not built, so the fallback below names the state.
    if len(region.states) == 1:
        town_ll = [(p[2], p[3]) for p in places]
        for name in [n for n, geom in state_geoms.items() if not outline_holds_most(geom, town_ll)]:
            print(f"  {name}: outline holds under half the towns, not used")
            del state_geoms[name]
    print(f"  states: {sorted(state_geoms)}")

    # If exactly one configured state's outline could not be built (coastal
    # outlines are often incomplete in extracts), it is "everything else".
    missing = [name for name in region.states if name not in state_geoms]
    fallback_state = missing[0] if len(missing) == 1 else None
    if fallback_state:
        print(f"  {fallback_state}: outline not built, used for roads outside the other states")

    def state_of(lon, lat):
        pt = shapely.Point(lon, lat)
        for name, geom in state_geoms.items():
            if geom.contains(pt):
                return name
        return fallback_state

    typical = typical_numbered_limits(osm, state_of, region.speed_defaults, imperial)
    print(f"  typical posted limits on numbered routes: {typical}")
    # Kept for scripts/typical_numbered.py, which makes the on-request scorer's table.
    by_state: dict[str, dict] = {}
    for (st, cls), mph in sorted(typical.items(), key=lambda kv: (str(kv[0][0]), kv[0][1])):
        by_state.setdefault(st or "", {})[cls] = mph
    region.out_dir.mkdir(parents=True, exist_ok=True)
    write_text(region.out_dir / "typical_numbered.json", json.dumps(by_state, indent=1))

    dem = Dem(region.raw_dir / "dem")
    land = Landcover(region.raw_dir / "landcover", region.bbox)
    if not land.covered:
        land = None
        print("  no land cover tiles; forest and water from OpenStreetMap only")
    else:
        print(f"land cover loaded ({time.time() - t0:.0f}s)")
    sc = cfg["scenery"]
    fl = cfg["flow"]
    roads = []
    # Aerial-photo surface predictions (python -m pipeline surface), if present.
    pred_path = region.out_dir / "surface_pred.json"
    surface_pred = moves.carried(json.loads(pred_path.read_text(encoding="utf-8"))["roads"] if pred_path.exists() else {})
    print(f"  surface predictions: {len(surface_pred)} roads")

    # Verdicts from the road-check page (review/index.html), saved to data/review/verdicts.json.
    vpath = REVIEW_DIR / "verdicts.json"
    # A road whose ID changed in a rebuild keeps what people said about it, if it's mostly the same road.
    verdicts = moves.carried(json.loads(vpath.read_text(encoding="utf-8")) if vpath.exists() else {})
    print(f"  review verdicts: {len(verdicts)}")
    # Members' reported limits and pavement ratings (13.29), from `python -m pipeline.members fetch`.
    members = moves.carried(member_reports.load())
    road_checks = moves.carried(member_reports.load_checks())
    print(f"  accepted road checks: {len(road_checks)} roads")
    print(f"  member reports: {len(members)} roads")

    # Off-road parks, parks, fee areas, and neighborhoods.
    # Some park and fee-area outlines on the map cross themselves (one in Arizona
    # stopped a whole run), so repair them before measuring how much road is inside.
    venue_items = []
    for k, (geom, name) in osm.venues.items():
        p = to_proj(geom)
        if not p.is_valid:
            p = shapely.make_valid(p)
        venue_items.append((k[0], name, p))
    venue_tree = STRtree([v[2] for v in venue_items]) if venue_items else None
    print(f"  venues: {Counter(v[0] for v in venue_items)}")
    ov_buildings = overture.path(region, "buildings")
    ov_places = overture.path(region, "places")
    if ov_buildings is not None:
        # Overture buildings include Microsoft and Google footprints, far more
        # complete than OpenStreetMap's rural buildings. ODbL.
        import duckdb
        bll = duckdb.sql(
            f"select (bbox.xmin + bbox.xmax) / 2, (bbox.ymin + bbox.ymax) / 2 from '{ov_buildings.as_posix()}'"
        ).fetchnumpy()
        bll = np.column_stack(list(bll.values()))
        src = "Overture"
    else:
        bll = np.column_stack([np.frombuffer(osm.building_lon), np.frombuffer(osm.building_lat)])
        src = "OpenStreetMap"
    building_tree = STRtree(shapely.points(proj(bll))) if len(bll) else None
    print(f"  buildings: {len(bll)} from {src}")
    # Off-road parks and race tracks as points (Overture places, CDLA Permissive 2.0).
    venue_points = []
    if ov_places is not None:
        import duckdb
        rows = duckdb.sql(
            f"select names.primary, taxonomy.primary, (bbox.xmin + bbox.xmax) / 2, (bbox.ymin + bbox.ymax) / 2 "
            f"from '{ov_places.as_posix()}' where confidence >= 0.5 and taxonomy.primary in "
            # Not rental and tour offices (12.4): no roads of their own.
            f"('atv_recreation_park', 'race_track', 'motor_race_track', 'go_kart_club')"
        ).fetchall()
        venue_points = [(r[0], r[1], proj(np.array([[r[2], r[3]]]))[0]) for r in rows]
    vp_tree = STRtree(shapely.points([v[2] for v in venue_points])) if venue_points else None
    print(f"  off-road and motor venues (points): {len(venue_points)}")
    service_nodes = np.unique(np.frombuffer(osm.service_refs, dtype=np.int64))
    # Federal road data (FHWA HPMS, public domain): owner, surface, posted limits, traffic, roughness.
    hp_geoms, hp_props = [], []
    for st in region.state_codes:
        pth = hpms.cache_path(region, st)
        if not pth.exists():
            continue
        for f in json.loads(pth.read_text(encoding="utf-8"))["features"]:
            gg = f["geometry"]
            parts = gg["coordinates"] if gg["type"] == "MultiLineString" else [gg["coordinates"]]
            for part in parts:
                if len(part) >= 2:
                    hp_geoms.append(shapely.LineString(proj(np.asarray(part, dtype=float)[:, :2])))
                    hp_props.append(f["properties"])
    hp_tree = STRtree(hp_geoms) if hp_geoms else None
    print(f"  federal road sections (HPMS {hpms.YEAR}): {len(hp_geoms)}")
    # Pavement measured in the newer edition (plan 166): the newest measurement counts.
    newer_lines, newer_props = [], []
    for st in region.state_codes:
        pth = hpms.newer_path(region, st)
        if not pth.exists():
            continue
        for f in json.loads(pth.read_text(encoding="utf-8"))["features"]:
            gg = f["geometry"]
            for part in gg["coordinates"] if gg["type"] == "MultiLineString" else [gg["coordinates"]]:
                if len(part) >= 2:
                    newer_lines.append(shapely.LineString(proj(np.asarray(part, dtype=float)[:, :2])))
                    newer_props.append(f["properties"])
    newer_lines = np.asarray(newer_lines, dtype=object)
    newer_tree = STRtree(newer_lines) if len(newer_lines) else None
    print(f"  measured federal sections (HPMS {hpms.NEWER_YEAR}): {len(newer_lines)}")
    pc = cfg["pavement"]
    hc = cfg["homes"]
    route_ref = state_route_ref(region.state_codes)
    # A state's speed sign survey (13.28), only where scoring.toml turns it on.
    # SUNDAY_LINE_SPEED_SIGNS (comma-separated states) turns it on for one run, to compare.
    signs_on = cfg.get("speed_signs", {}).get("states", []) + [s for s in os.environ.get("SUNDAY_LINE_SPEED_SIGNS", "").split(",") if s]
    signs = SignIndex(region.states, signs_on, fwd,
                      ways=lambda: (list(osm.ways), [shapely.LineString(xy_of(w)) for w in osm.ways]))
    # Limits from a state's own road data (plan 172), where nothing else has one.
    state_limits = LimitIndex(region.states, limits_on(), fwd)
    # A state's own pavement survey (plan 165), for roads federal data didn't measure.
    surveys = SurveyIndex(region.states, surveys_on(), fwd, pc["iri_curve"])

    end_roads = roads_at(pieces, osm.ways, END_REACH_M)
    for ch, xy, cum, oa, ob, length, wc in pieces:
        pxy = xy[oa : ob + 1]
        pcum = cum[oa : ob + 1] - cum[oa]
        nodes = ch.nodes[oa : ob + 1]
        seg_way = ch.seg_way[oa:ob]
        seg_len = g.seg_lengths(pxy)
        km = length / 1000.0
        one_way = one_way_track(ch, oa, ob, osm.ways)
        if one_way is None:
            continue  # its one-way parts point at each other: nobody can drive it end to end

        mid_ll = ch.lonlat[(oa + ob) // 2]
        # A way that crosses the box edge comes in whole; a piece centered
        # past the edge belongs to the next region (Alaska's Yukon side, plan 64).
        bw, bs, be, bn = region.bbox
        if not (bw <= mid_ll[0] <= be and bs <= mid_ll[1] <= bn):
            continue
        state = state_of(mid_ll[0], mid_ll[1])
        # Built-up land around each segment. Many rural roads are mapped as
        # "residential", so only built-up stretches count as city streets (11.33).
        piece_ll = ch.lonlat[oa : ob + 1]
        if land is not None:
            in_town = land.window_means((piece_ll[:-1] + piece_ll[1:]) / 2, 100, "built") >= hc["neighborhood_built_share"]
        else:
            in_town = np.ones(len(seg_len), dtype=bool)
        line_p = shapely.LineString(pxy)
        n_buildings = len(building_tree.query(line_p, predicate="dwithin", distance=hc["building_within_m"])) if building_tree is not None else 0
        n_driveways = count_in_sorted(nodes, service_nodes)
        homes_per_km = (n_buildings + n_driveways) / km
        if homes_per_km >= hc["neighborhood_homes_per_km"]:
            in_town[:] = True  # a subdivision under trees: little built-up land, many homes
        sd = region.speed_defaults.get(state) if state else None

        # Match each segment to the nearest federal road section (within 12 m).
        seg_hp = [None] * len(seg_len)
        if hp_tree is not None:
            cand = np.sort(hp_tree.query(line_p, predicate="dwithin", distance=15))
            seg_hp = pick_sections([hp_geoms[j] for j in cand], [hp_props[j] for j in cand],
                                   shapely.points((pxy[:-1] + pxy[1:]) / 2), 12)
        seg_newer = [None] * len(seg_len)
        if newer_tree is not None:
            seg_newer = [None if j is None else newer_props[j] for j in same_way(newer_lines, newer_tree, pxy, 12)]
        kept_by_state = mostly_state_kept(seg_hp, seg_len)
        rid = hashlib.sha1(f"osm:{nodes[0]}:{nodes[-1]}".encode()).hexdigest()[:12]
        member_limit = member_reports.reported_limit(members.get(rid))
        member_posted_len = 0.0
        seg_sign = signs.for_road(pxy, pcum, [osm.ways[int(w)]["tags"] for w in seg_way], seg_way) if signs else None
        seg_state = state_limits.for_road(pxy, seg_len, in_town) if state_limits else None
        sign_posted_len = state_posted_len = legal_len = 0.0
        limit_credit = None
        hp_len = 0.0
        own_len = Counter()
        aadt_sum = aadt_len = iri_sum = iri_len = hp_unpaved_len = fhwa_posted_len = 0.0
        crack_sum = crack_len = rut_sum = rut_len = 0.0
        fsys_len = Counter()

        # Per-segment tag factors, length weighted
        surf_vals, surf_kinds, quiet_vals = [], Counter(), []
        speed_by_val = Counter()
        untagged_len = 0.0
        seg_limit = np.zeros(len(seg_len))
        seg_posted = np.zeros(len(seg_len), dtype=bool)
        seg_guess = [None] * len(seg_len)  # (group, source) where the limit is a guess (14.8)
        src_len = Counter()
        class_len = Counter()
        names, refs_c = Counter(), Counter()
        bridge = np.zeros(len(seg_len), dtype=bool)
        byway_len = 0.0
        byway_name = None
        capped_len = 0.0  # a posted limit that the Park Service's own limit overrides
        # Segments inside a park or other protected land (14.10): a guess there
        # follows roads in parks, not the state's county roads.
        in_park = np.zeros(len(seg_len), dtype=bool)
        if trees.get("protected") is not None:
            hit = trees["protected"].query(shapely.points((pxy[:-1] + pxy[1:]) / 2), predicate="intersects")
            in_park[np.unique(hit[0])] = True
        for i, (wid, L) in enumerate(zip(seg_way, seg_len)):
            way = osm.ways[int(wid)]
            tags, hw = way["tags"], way["highway"]
            s, kind = surface_score(tags, hw, cfg["surface"])
            surf_vals.append(s)
            surf_kinds[kind] += L
            quiet_vals.append(quiet_score(tags, hw, cfg["quiet"]))
            class_len[hw] += L
            hp = seg_hp[i]
            if hp is not None:
                hp_len += L
                if hp.get("ownership") is not None:
                    own_len[int(hp["ownership"])] += L
                if hp.get("aadt"):
                    aadt_sum += hp["aadt"] * L
                    aadt_len += L
                if hp.get("f_system"):
                    fsys_len[int(hp["f_system"])] += L
                if hp.get("surface_type") in hpms.SURFACE_UNPAVED:
                    hp_unpaved_len += L
            v = hpms.newest(seg_newer[i], hp, "iri")
            if v is not None:
                iri_sum += v * L
                iri_len += L
            v = hpms.newest(seg_newer[i], hp, "cracking_percent")
            if v is not None:
                crack_sum += v * L
                crack_len += L
            v = hpms.newest(seg_newer[i], hp, "rutting")
            if v is not None:
                rut_sum += v * L
                rut_len += L
            speeds = parse_maxspeed(tags.get("maxspeed"), imperial)
            if speeds:
                for v in speeds:
                    speed_by_val[v] += L
                seg_limit[i] = min(speeds)
                seg_posted[i] = True
            elif member_limit is not None:
                # Members report the posted limit (13.29): they see today's signs.
                seg_limit[i] = float(member_limit)
                seg_posted[i] = True
                member_posted_len += L
            elif imperial and hp is not None and fhwa_limit(hp.get("speed_limit"), hw) is not None:
                # Posted limit the state DOT reported to FHWA.
                seg_limit[i] = fhwa_limit(hp.get("speed_limit"), hw)
                seg_posted[i] = True
                fhwa_posted_len += L
            elif seg_sign is not None and seg_sign[i] is not None:
                # A surveyed sign on this road (13.28).
                seg_limit[i] = float(seg_sign[i])
                seg_posted[i] = True
                sign_posted_len += L
            elif seg_state is not None and seg_state[i] is not None:
                # The state's own record (plan 172): posted, or its legal limit where nobody posted one.
                seg_limit[i], legal, limit_credit = seg_state[i]
                if legal:
                    untagged_len += L
                    legal_len += L
                    src_len["state_default"] += L
                else:
                    seg_posted[i] = True
                    state_posted_len += L
            else:
                untagged_len += L
                seg_limit[i], src, group = guess_limit(
                    tags, hw, ownership=hp.get("ownership") if hp else None, route_ref=route_ref, kept_by_state=kept_by_state,
                    in_town=bool(in_town[i]), in_park=bool(in_park[i]), sd=sd, state=state, typical=typical, region=region)
                src_len[src] += L
                if group:
                    seg_guess[i] = (group, src)
            if imperial and seg_posted[i]:
                # Checked by a person who drives it (plan 73).
                lon, lat = (piece_ll[i] + piece_ll[i + 1]) / 2
                seg_limit[i] = checked_limits.raised(seg_limit[i], tags.get("name"), lon, lat)
            if imperial:
                cap = rules.park_service_cap(
                    tags.get("name"), hp.get("ownership") if hp else None, bool(seg_posted[i]), cfg)
                if cap is not None and seg_limit[i] > cap:
                    seg_limit[i] = cap
                    if seg_posted[i]:
                        capped_len += L
            if tags.get("bridge") not in (None, "no"):
                bridge[i] = True
            if int(wid) in osm.byway_members:
                byway_len += L
                byway_name = byway_name or osm.byway_names.get(int(wid))
            if tags.get("name"):
                names[tags["name"]] += L
            if tags.get("ref"):
                refs_c[tags["ref"].split(";")[0]] += L
        total_len = seg_len.sum()
        surface = float(np.dot(surf_vals, seg_len) / total_len)
        quiet = float(np.dot(quiet_vals, seg_len) / total_len)
        surface_shares = {k: round(v / total_len, 2) for k, v in surf_kinds.items()}
        surface_label = surf_kinds.most_common(1)[0][0]
        paved = surf_kinds["unpaved"] < 0.2 * total_len
        sp = surface_pred.get(rid, {})
        p_unpaved = sp.get("p_unpaved")
        surface_check = None
        if p_unpaved is not None:
            if surface_shares.get("untagged", 0) >= 0.5:
                if p_unpaved >= cfg["surface"]["photo_unpaved_at"]:
                    paved, surface_label = False, "likely_unpaved"
                    surface = cfg["surface"]["unpaved"]
                elif p_unpaved >= cfg["surface"]["photo_unsure_at"]:
                    surface_check = "aerial photos unclear: could be gravel"
            elif paved and p_unpaved >= cfg["surface"]["photo_override_at"]:
                paved, surface_label = False, "likely_unpaved"
                surface_check = "mapped as paved, but aerial photos look like gravel"

        owner = max(own_len, key=own_len.get) if own_len and hp_len >= MOSTLY * total_len else None
        aadt = aadt_sum / aadt_len if aadt_len >= MOSTLY * total_len else None
        iri = iri_sum / iri_len if iri_len >= MOSTLY * total_len else None
        cracking = crack_sum / crack_len if crack_len >= MOSTLY * total_len else None
        rutting = rut_sum / rut_len if rut_len >= MOSTLY * total_len else None
        f_system = max(fsys_len, key=fsys_len.get) if fsys_len else None
        hp_unpaved = hp_unpaved_len >= MOSTLY * total_len
        if hp_unpaved and paved and surface_shares.get("paved", 0) < 0.5:
            paved, surface_label = False, "likely_unpaved"
            surface_check = "unpaved in federal road data"
        from_agency = [osm.ways[int(w)].get("surface_from_agency", False) for w in seg_way]
        if not paved and surface_check is None and float(seg_len[from_agency].sum()) >= MOSTLY * total_len:
            surface_check = "unpaved in federal road data"  # the forest's or park's own record; the map doesn't say
        # Dirt roads on public land (plan 175): who lets the public drive them, and whether to bring clearance.
        clearance, park = None, None
        if surface_shares.get("paved", 0) < 0.5:
            way_tags = [osm.ways[int(w)]["tags"] for w in seg_way]
            needs = float(seg_len[[high_clearance(t) for t in way_tags]].sum()) / total_len
            if land_roads.forest_shares(pxy, seg_len)[2] >= 0.5 or needs >= 0.5:
                clearance = "high"
            if not paved and (unit := land_roads.park_at(*mid_ll)):
                park = unit[1]
                # A park's dirt road the map calls bad, or grade 3, is one the parks tell low cars to skip (Titus Canyon).
                bad = [high_clearance(t) or t.get("smoothness") == "bad" or t.get("tracktype") == "grade3" for t in way_tags]
                if float(seg_len[bad].sum()) >= 0.2 * total_len:
                    clearance = "high"
        if aadt is not None:
            quiet = quiet_from_traffic(aadt)
        state_ref = any(route_ref.match(r) for r in refs_c)
        main_class = class_len.most_common(1)[0][0]
        verdict = verdicts.get(rid, {}).get("verdict")
        checks_here = [] if verdict else road_checks.get(rid, [])  # Ethan's own verdict comes first
        no_federal = iri is None and cracking is None and rutting is None
        pavement, pavement_why, pavement_measured = pavement_score(
            pc, state=state, owner=owner, state_ref=state_ref, hp_unpaved=hp_unpaved,
            iri=iri, cracking=cracking, rutting=rutting, f_system=f_system, highway=main_class,
            rural=float(seg_len[in_town].sum()) < 0.5 * total_len,
            tagged_paved=surface_shares.get("paved", 0) >= 0.5, p_unpaved=p_unpaved,
            photo_used=surface_shares.get("untagged", 0) >= 0.5, verdict=verdict,
            members=member_reports.pavement_verdict(members.get(rid)),
            check=member_reports.pavement_check(checks_here),
            city_street=main_class in CITY_CLASSES and float(seg_len[in_town].sum()) >= 0.5 * total_len,
            survey=surveys.for_road(pxy, seg_len, MOSTLY) if surveys and no_federal else None,
        )
        pavement_known = pavement_measured  # measured, members' ratings, or a person's check (plan 14.2)

        # A guessed limit follows the curves (14.8): no faster than roads with these
        # curves are typically posted. Mountain roads were guessed 45 where the
        # Tail of the Dragon, with the same curves, is posted 30.
        dm_shape = drive.shape_drive(pxy, c_cand, bands, cfg["drive"])
        curve_capped_len = 0.0
        if imperial and any(seg_guess):
            pace = dm_shape["avg_speed_ms"] / drive.MPH
            for group in ("state", "local"):
                cap = curve_limit(pace, group)
                if cap is None:
                    continue
                for i, guess in enumerate(seg_guess):
                    if guess and guess[0] == group and seg_limit[i] > cap:
                        seg_limit[i] = cap
                        L = float(seg_len[i])
                        curve_capped_len += L
                        src_len[guess[1]] -= L  # below the state default now: an estimate
                        src_len["estimated"] += L

        # Speed limits: posted (OpenStreetMap or FHWA) first, then estimates.
        # "Posted" only when nearly all of it is posted (11.81: it was up to a quarter
        # estimated), and then the range shown is from the posted stretches only, so
        # an estimate never reads as a posted limit.
        share_untagged = untagged_len / total_len
        posted_only = share_untagged <= 0.05
        by_val = Counter()
        for v, L, is_posted in zip(seg_limit, seg_len, seg_posted):
            if is_posted or not posted_only:
                by_val[int(v)] += L
        counted = sum(by_val.values())
        shown = [v for v, L in by_val.items() if L >= min(200, 0.1 * counted)] or [int(max(by_val, key=by_val.get))]
        speed_min, speed_max = min(shown), max(shown)
        main_src = src_len.most_common(1)[0][0] if src_len else "posted"
        if posted_only:
            speed_source = "posted"
        elif share_untagged < 0.75:
            speed_source = "partly_default" if main_src == "state_default" else "partly_estimated"
        else:
            speed_source = main_src
        speed_share = {v: float(seg_len[seg_limit >= v].sum() / total_len)
                       for v in {*rules.SHARE_MPH, cfg["categories"]["min_speed"], cfg["categories"]["slow_speed"]}}

        # Driving model: how hard the road works a car at legal speeds.
        unit = drive.MPH if imperial else 1 / 3.6

        def limit_at(dd, seg_limit=seg_limit, pcum=pcum):
            i = np.clip(np.searchsorted(pcum, dd, side="right") - 1, 0, len(seg_limit) - 1)
            return seg_limit[i] * unit

        dm, dm_shape = drive.analyze_both(pxy, limit_at, c_cand, bands, cfg["drive"], shape=dm_shape)
        ds = drive.scores(dm, dm_shape, cfg["drive"])
        twisty, speed_score = ds["twisty"], ds["speed"]

        # Interruptions (interior nodes only)
        # Homes along the road: buildings near it and driveways joining it.
        venue_share = Counter()
        venue_name = {}
        if venue_tree is not None:
            for j in venue_tree.query(line_p, predicate="intersects"):
                kind, name, geom = venue_items[j]
                inside = line_p.intersection(geom).length / max(line_p.length, 1)
                if inside > venue_share[kind]:
                    venue_share[kind] = inside
                    venue_name[kind] = name

        near_venue = None
        if vp_tree is not None:
            hit = vp_tree.query(line_p, predicate="dwithin", distance=hc["venue_point_within_m"])
            if len(hit):
                near_venue = venue_points[int(hit[0])][0]

        interior = nodes[1:-1]
        deg = degree(interior)
        junction = deg >= 3
        weight_sum = 0.0
        for k in np.nonzero(junction)[0]:
            own = (road_rank(osm.ways[int(seg_way[k])]["highway"]), road_rank(osm.ways[int(seg_way[k + 1])]["highway"]))
            weight_sum += junction_weight(other_rank(int(interior[k]), own), max(own), fl)
        n_stop = n_signals = 0
        for k, nid in enumerate(interior):
            sig = osm.signals.get(int(nid))
            if not sig:
                continue
            kind, extra = sig
            if kind == "stop" and not stop_counts(extra.get("stop", ""), bool(junction[k])):
                continue
            weight_sum += fl[kind]
            n_stop += kind == "stop"
            n_signals += kind == "signals"
        flow = g.decay(weight_sum / km, fl["scale"])

        # Elevation
        ev = cfg["elevation"]
        d, sxy = resample(pxy, pcum, ev["sample_every_m"])
        lon, lat = inv.transform(sxy[:, 0], sxy[:, 1])
        elev = dem.sample(np.column_stack([lon, lat]))
        seg_idx = np.clip(np.searchsorted(pcum, d, side="right") - 1, 0, len(bridge) - 1)
        elev[bridge[seg_idx]] = np.nan
        good = ~np.isnan(elev)
        if good.sum() >= 2:
            elev = np.interp(d, d[good], elev[good])
            elev_s, climb, descent = smoothed_climb(elev)
            elevation = elevation_score(climb, descent, km, ev["scale"])
            step = max(1, len(d) // 100)
            profile = [[round(float(d[i])), round(float(elev_s[i]), 1)] for i in range(0, len(d), step)]
            if profile[-1][0] != round(float(d[-1])):
                profile.append([round(float(d[-1])), round(float(elev_s[-1]), 1)])
            elev_range = (float(elev_s.min()), float(elev_s.max()))
        else:
            climb = descent = 0.0
            elevation = 0.0
            profile = []
            elev_range = (None, None)

        # Scenery
        d2, pts_xy = resample(pxy, pcum, sc["sample_every_m"])
        pts = shapely.points(pts_xy)

        def share(kind, dist):
            t = trees.get(kind)
            if t is None:
                return 0.0
            if dist == 0:
                hits = t.query(pts, predicate="intersects")
            else:
                hits = t.query(pts, predicate="dwithin", distance=dist)
            return len(np.unique(hits[0])) / len(pts) if hits.size else 0.0

        def hits(kind, dist):
            t = trees.get(kind)
            mask = np.zeros(len(pts), dtype=bool)
            if t is not None:
                found = t.query(pts, predicate="dwithin", distance=dist)
                mask[np.unique(found[0])] = True
            return mask

        if land is not None:
            plon, plat = inv.transform(pts_xy[:, 0], pts_xy[:, 1])
            pll = np.column_stack([plon, plat])
            # Forest: average tree cover around the road (satellite land cover).
            forest = float(land.window_means(pll, sc["forest_within_m"], "tree").mean())
            near_water = land.window_means(pll, sc["water_within_m"], "water") >= sc["water_min_share"]
            near_wet = land.window_means(pll, sc["water_within_m"], "wetland") >= sc["wetland_min_share"]
            water = float((near_water | hits("water", sc["water_within_m"])).mean())
            wetland = float((near_wet | hits("wetland", sc["water_within_m"])).mean())
        else:
            forest = share("forest", sc["forest_within_m"])
            water = share("water", sc["water_within_m"])
            wetland = share("wetland", sc["water_within_m"])
        protected = share("protected", 0)
        built_share = float(land.window_means(pll, 100, "built").mean()) if land is not None else 0.0
        water_eff = min(1.0, max(water, wetland * sc["wetland_weight"]))
        byway = byway_len / total_len >= sc["byway_min_share"]
        scenic_raw = (
            sc["w_forest"] * forest
            + sc["w_water"] * water_eff
            + sc["w_protected"] * protected
            + (sc["byway_bonus"] if byway else 0.0)
        )
        scenic = 100.0 * min(1.0, scenic_raw)

        ow = cfg["overall"]
        overall = overall_score(
            dict(twisty=twisty, speed=speed_score, scenic=scenic, flow=flow, elevation=elevation, quiet=quiet,
                 surface=surface, pavement=pavement, pavement_known=int(pavement_known)), ow)
        # Driver's roads: the main list. Everything else still appears in the
        # Most Scenic list and in search, just not ranked as a driver's road.
        cat = cfg["categories"]
        maintained_by = {1: "state", 2: "county", 3: "town", 4: "city"}.get(owner) if owner else ("state" if state_ref else None)
        excluded_because = []
        slow = rules.speed_reason(speed_share, round(overall), cfg, "mph" if imperial else "km/h")
        if slow:
            excluded_because.append(slow)
        if not paved:
            if surface_check == "unpaved in federal road data":
                excluded_because.append("unpaved in federal road data")
            else:
                excluded_because.append("looks like gravel in aerial photos" if surface_label == "likely_unpaved" else "tagged unpaved in OpenStreetMap")
        elif surface_check:
            excluded_because.append("surface unclear in aerial photos (needs a check)")
        elif pavement_measured and pavement < cat["min_pavement"]:
            excluded_because.append(f"{pavement_why}: rough pavement")
        elif rules.back_road(
                highway=main_class, maintained_by=maintained_by, untagged_share=surface_shares.get("untagged", 0),
                pavement_measured=pavement_measured,
                homes_per_km=homes_per_km if building_tree is not None else None,
                name=names.most_common(1)[0][0] if names else None,
                ref=refs_c.most_common(1)[0][0] if refs_c else None, cfg=cfg):
            excluded_because.append(rules.BACK_ROAD)  # plan 20
        if near_venue:
            excluded_because.append(f"next to an off-road or motor venue ({near_venue})")
        if venue_share["offroad"] >= 0.3:
            excluded_because.append(f"inside an off-road or motor park ({venue_name['offroad'] or 'unnamed'})")
        # A numbered route through a base is usually open (the Glenn Highway past
        # Elmendorf); the base's own streets aren't.
        if venue_share["military"] >= 0.5 and not refs_c and maintained_by != "state":
            excluded_because.append(f"on a military base ({venue_name['military'] or 'closed to the public'})")
        for kind in ("park", "fee"):
            if venue_share[kind] >= 0.5:
                excluded_because.append(f"inside {venue_name[kind] or 'a park'} (may charge entry)")
        # Roads through neighborhoods and cities count too (11.33); homes_per_km
        # and built_share are still recorded for each road.
        # The rounded score, the one people see: a road shown as 30 isn't "under 30".
        if round(overall) < cat["min_overall"]:
            excluded_because.append(f"overall score under {cat['min_overall']}")
        excluded_because = rules.keep_reasons(excluded_because, maintained_by, cfg)
        if verdict == "good":
            excluded_because = []  # a person checked it
        elif verdict in VERDICT_REASONS:
            excluded_because = [VERDICT_REASONS[verdict]]
            if verdict == "gravel":
                paved, surface_label = False, "unpaved"
        elif checks_here:
            # Accepted road checks (plan 14.3), the same reasons the app adds (lib/roadData.ts).
            against = [k for k in checks_here if k != "paved"]
            if against:
                if "rough" in against:  # the check's reason says it; drop the score's own
                    excluded_because = [e for e in excluded_because if not e.endswith(": rough pavement")]
                excluded_because += [CHECK_REASONS[k] for k in against if CHECK_REASONS[k] not in excluded_because]
                if "gravel" in against:
                    paved, surface_label = False, "unpaved"
            else:
                excluded_because = [e for e in excluded_because if "needs a check" not in e]

        # Naming and location
        own = {x.strip() for x in (*names, *(r for w in dict.fromkeys(seg_way.tolist()) for r in osm.ways[int(w)]["tags"].get("ref", "").split(";")))}
        meets = [met_at(ch, cum, i, end_roads, osm.ways, own, END_REACH_M) for i in (oa, ob)]
        also = other_names([(osm.ways[int(w)]["tags"], float(L)) for w, L in zip(seg_way, seg_len)], own)
        name = names.most_common(1)[0][0] if names else None
        ref = refs_c.most_common(1)[0][0] if refs_c else None
        if c_cand["require_name"] and not name and not ref:
            continue  # unnamed ways are often private, military, or logging roads
        if name and ref and ref not in name:
            display = f"{name} ({ref})"
        else:
            display = name or ref or "Unnamed road"
        mid = pxy[len(pxy) // 2]
        near = None
        if len(place_xy):
            dist = np.hypot(*(place_xy - mid).T)
            # Prefer a town or city within 15 km, else the closest place.
            order = np.argsort(dist)
            near = places[order[0]][0]
            for j in order[:30]:
                if places[j][1] in ("city", "town") and dist[j] < 15000:
                    near = places[j][0]
                    break
        mid_lon, mid_lat = inv.transform(mid[0], mid[1])
        lonlat = ch.lonlat[oa : ob + 1]
        scenery_tags = [
            t for t, v in (("forest", forest > 0.4), ("water", water_eff > 0.25),
                           ("protected", protected > 0.3), ("byway", byway)) if v
        ]
        road = {
            "id": rid,
            "name": display,
            "osm_name": name,
            "ref": ref,
            "near": near,
            "highway": main_class,
            "length_m": round(length),
            "score_overall": round(overall),
            "drivers_road": not excluded_because,
            "not_drivers_road_because": excluded_because,
            "score_twisty": round(twisty),
            "score_speed": round(speed_score),
            "drive": {
                "avg_lateral_g": round(dm_shape["mean_lat_g"], 3),
                "hard_cornering_share": round(dm_shape["hard_share"], 2),
                "braking_per_km": round(dm_shape["braking_ms_per_km"], 1),
                "esses_per_km": round(dm_shape["transitions_per_km"], 2),
                "limit_fit": round(ds["limit_fit"], 2),
                "legal_avg_speed": round(ds["avg_mph"] if imperial else dm["avg_speed_ms"] * 3.6),
            },
            # Per-section sums so the app can score a stretch of the road (11.26).
            "drive_bins": dm.get("bins"),
            "score_scenic": round(scenic),
            "score_elevation": round(elevation),
            "score_flow": round(flow),
            "score_quiet": round(quiet),
            "score_surface": round(surface),
            "score_pavement": round(pavement),
            "score_pavement_known": int(pavement_known),
            "pavement_why": pavement_why,
            "maintained_by": maintained_by,
            "clearance": clearance,
            "park": park,
            "one_way": one_way,
            "meets": meets,
            "also": also,
            "traffic_aadt": round(aadt) if aadt is not None else None,
            "iri": round(iri) if iri is not None else None,
            "cracking_percent": round(cracking, 1) if cracking is not None else None,
            "pavement_measured": pavement_measured,
            "speed_posted_fhwa_share": round(fhwa_posted_len / total_len, 2),
            "speed_posted_signs_share": round(sign_posted_len / total_len, 2),
            "speed_posted_state_share": round(state_posted_len / total_len, 2),
            "speed_legal_state_share": round(legal_len / total_len, 2),
            "speed_posted_members_share": round(member_posted_len / total_len, 2),
            "curve_m_per_km": round(wc / km),
            "climb_m": round(climb),
            "descent_m": round(descent),
            "elev_min_m": None if elev_range[0] is None else round(elev_range[0]),
            "elev_max_m": None if elev_range[1] is None else round(elev_range[1]),
            "interruptions": {
                "junctions": int(junction.sum()), "stops": n_stop, "signals": n_signals,
                "per_km": round(weight_sum / km, 2),
            },
            "scenery": {
                "forest": round(forest, 2), "water": round(water, 2), "wetland": round(wetland, 2),
                "protected": round(protected, 2), "byway": byway_name if byway else None,
            },
            "scenery_tags": scenery_tags,
            "surface": surface_label,
            "surface_shares": surface_shares,
            "surface_p_unpaved": p_unpaved,
            "surface_check": surface_check,
            "paved": bool(paved),
            "gravel_road": surface_label in ("unpaved", "likely_unpaved"),
            "homes_per_km": round(homes_per_km, 1),
            "near_venue": near_venue,
            "checked": verdict,
            "built_share": round(built_share, 3),
            "venues": {k: {"share": round(v, 2), "name": venue_name.get(k)} for k, v in venue_share.items() if v > 0},
            "speed_min": speed_min,
            "speed_max": speed_max,
            "speed_units": "mph" if imperial else "km/h",
            "speed_source": speed_source,
            "speed_share": {str(v): round(speed_share[v], 3) for v in sorted(speed_share)},
            # The state's default-speed law only explains defaults; the FHWA line only posted limits.
            "speed_default_note": (f"The state's legal limit where none is posted, from {limit_credit}'s speed limit data."
                                   if speed_source in ("state_default", "partly_default") and legal_len >= 0.5 * total_len
                                   else sd.get("source") if sd and speed_source in ("state_default", "partly_default")
                                   else "Limit published by the National Park Service."
                                   if speed_source == "posted" and capped_len >= 0.5 * total_len
                                   else f"Posted limit reported by {members[rid]['limit_reports']} members."
                                   if speed_source == "posted" and member_posted_len >= 0.5 * total_len
                                   else "Posted limit reported by the state DOT to FHWA (HPMS 2024)."
                                   if speed_source == "posted" and fhwa_posted_len >= 0.5 * total_len
                                   else "Guessed from how roads with curves like these are posted."
                                   if speed_source in ("estimated", "partly_estimated") and curve_capped_len >= 0.5 * total_len
                                   else None),
            "state": state,
            "osm_way_ids": sorted({int(x) for x in seg_way}),
            "mid": [round(mid_lon, 5), round(mid_lat, 5)],
            "elev_profile": profile,
            "geometry": [[round(x, 6), round(y, 6)] for x, y in lonlat],
            "scoring_version": cfg["version"],
            "status": "candidate",
            "source": "osm",
        }
        if home_xy is not None:
            road["home_mi"] = round(float(np.hypot(*(mid - home_xy))) / 1609.344, 1)
        roads.append(road)
    roads.sort(key=lambda r: -r["score_overall"])
    write_outputs(region, roads)
    print(f"candidates: {len(roads)} ({time.time() - t0:.0f}s)")
    return roads


def write_outputs(region: Region, roads: list[dict]) -> None:
    out = region.out_dir
    out.mkdir(parents=True, exist_ok=True)
    features = []
    for r in roads:
        props = {k: v for k, v in r.items() if k != "geometry"}
        features.append({
            "type": "Feature",
            "id": r["id"],
            "properties": props,
            "geometry": {"type": "LineString", "coordinates": r["geometry"]},
        })
    fc = {
        "type": "FeatureCollection",
        "attribution": "© OpenStreetMap contributors. Derived data under the ODbL 1.0.",
        "license": "ODbL-1.0",
        "features": features,
    }
    write_text(out / "candidates.geojson", json.dumps(fc))
    cols = [
        "id", "name", "near", "highway", "length_m", "score_overall", "score_twisty",
        "score_scenic", "score_elevation", "score_flow", "score_quiet", "score_surface",
        "curve_m_per_km", "climb_m", "surface", "speed_min", "speed_max", "speed_source",
        "score_speed", "drivers_road",
        "home_mi", "mid",
    ]
    if region.home is None:
        cols.remove("home_mi")
    with (out / "candidates.csv").open("w", newline="", encoding="utf-8") as f:
        wr = csv.writer(f)
        wr.writerow(cols)
        for r in roads:
            wr.writerow([r[c] if c != "mid" else f"{r['mid'][1]},{r['mid'][0]}" for c in cols])
