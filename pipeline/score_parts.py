"""Scoring rules the national build and the on-request scorer share (13.25).

The two scored roads with separate copies of the same rules, and the copies had
drifted apart, so a road scored on request could come out different from the
same road in the national data. Each rule lives here once, as the build has
it. The build's output does not change; the on-request scorer's does.
"""

from __future__ import annotations

import numpy as np
import shapely
from shapely.strtree import STRtree

from . import geometry as g

# A federal (HPMS) posted limit outside this range is a data error, not a limit.
FHWA_MPH = (10, 85)

# Estimated limits by road class where no state rules apply. Every state's region
# file has these same four; the rest are the build's class estimates.
CLASS_ESTIMATES = {"motorway": 65, "trunk": 55, "residential": 25, "living_street": 15, "service": 15}
STATE_ESTIMATES = {"primary": 55, "secondary": 55, "tertiary": 45, "unclassified": 35}

# The share of a road federal data must cover before its traffic, owner,
# roughness, or surface counts for the whole road.
MOSTLY = 0.5

ELEVATION_SMOOTHING = 5  # samples averaged to take out elevation noise

# Two federal records this close to the same distance from a road are the same road
# reported twice. On three Missouri roads the twins were at most 8 cm apart.
SAME_ROAD_M = 0.5


def pick_sections(geoms: list, props: list[dict], points, within_m: float) -> list[dict | None]:
    """The federal record for each point: the nearest one within `within_m`, but
    among records on the same road (SAME_ROAD_M) one that says who owns it.

    Missouri reports many roads twice on the same line, once in full and once with
    only a route number. Taking whichever came first lost the owner, the
    roughness and the traffic on about half of a state road, and its guessed limit
    then followed county roads (found 2026-12-13)."""
    out: list[dict | None] = [None] * len(points)
    if not len(geoms) or not len(points):
        return out
    shapes = np.asarray(geoms, dtype=object)
    pts = np.asarray(points, dtype=object)
    pi, gj = STRtree(shapes).query(pts, predicate="dwithin", distance=within_m)
    if not len(pi):
        return out
    dist = shapely.distance(pts[pi], shapes[gj])
    nearest = np.full(len(pts), np.inf)
    np.minimum.at(nearest, pi, dist)
    no_owner = np.array([props[j].get("ownership") is None for j in gj])
    twin = dist <= nearest[pi] + SAME_ROAD_M
    # Last key first: by point, then owned before blank, then nearest, then file order (so a rebuild picks the same one).
    order = np.lexsort((gj, dist, no_owner, pi))
    for k in order[twin[order]]:
        if out[pi[k]] is None:
            out[pi[k]] = props[gj[k]]
    return out


def same_way(lines, tree: STRtree, pxy: np.ndarray, within_m: float, most_sine: float = 0.45) -> list[int | None]:
    """For each segment of a road, the nearest of `lines` running the same way
    (within about 27 degrees), so a side road or a crossing isn't matched."""
    out: list[int | None] = [None] * (len(pxy) - 1)
    mids = shapely.points((pxy[:-1] + pxy[1:]) / 2)
    i, j = tree.query(mids, predicate="dwithin", distance=within_m)
    if not len(i):
        return out
    at = shapely.line_locate_point(lines[j], mids[i])
    a = shapely.get_coordinates(shapely.line_interpolate_point(lines[j], np.maximum(at - 8, 0)))
    b = shapely.get_coordinates(shapely.line_interpolate_point(lines[j], at + 8))
    d = np.diff(pxy, axis=0)[i]
    off = np.abs(np.sin(np.arctan2(*d.T) - np.arctan2(*(b - a).T)))
    dist = shapely.distance(lines[j], mids[i])
    for k in np.lexsort((j, dist)):  # nearest first, then file order, so a rebuild picks the same one
        if off[k] < most_sine and out[i[k]] is None:
            out[i[k]] = int(j[k])
    return out


def mostly_state_kept(sections: list[dict | None], lengths) -> bool:
    """Federal data puts the state in charge of most of the road, so a stretch
    with no owner on it is most likely the state's too."""
    lengths = np.asarray(lengths, float)
    state = np.array([s is not None and s.get("ownership") == 1 for s in sections], dtype=bool)
    return bool(lengths[state].sum() >= MOSTLY * lengths.sum())


# Road size, to tell a side street joining from a crossing with a bigger road (plan 14.4).
ROAD_RANK = {
    "residential": 1, "living_street": 1, "unclassified": 2, "tertiary": 3, "tertiary_link": 3,
    "secondary": 4, "secondary_link": 4, "primary": 5, "primary_link": 5, "trunk": 6, "trunk_link": 6,
    "motorway": 7, "motorway_link": 7,
}


def road_rank(highway: str | None) -> int:
    return ROAD_RANK.get(highway or "", 2)


def junction_weight(other_rank: int, own_rank: int, fl: dict) -> float:
    """How much a junction interrupts the road (plan 14.4). A smaller road joining
    is usually the one that stops; a road its own size may have a stop or signal
    nobody mapped; a bigger road usually stops this one. Mapped stops and signals
    count on top, where they face this road."""
    if other_rank < own_rank:
        return fl["junction_smaller"]
    if other_rank == own_rank:
        return fl["junction_same"]
    return fl["junction_bigger"]


# Over 75 is only real on a freeway or a trunk road. West Virginia reports 80 and 85
# on four county roads (January 2027 rebuild).
FAST_MPH, FAST_CLASSES = 75, ("motorway", "trunk", "motorway_link", "trunk_link")


def fhwa_limit(speed_limit: float | None, highway: str | None = None) -> float | None:
    """A posted limit the state DOT reported to FHWA, if it looks real (for this class of road, when given)."""
    if highway is not None and highway not in FAST_CLASSES and (speed_limit or 0) > FAST_MPH:
        return None
    if speed_limit and FHWA_MPH[0] <= speed_limit <= FHWA_MPH[1]:
        return float(speed_limit)
    return None


def estimated_limit(highway: str) -> float:
    """A road class's estimated limit when there are no state rules."""
    return float(STATE_ESTIMATES.get(highway, CLASS_ESTIMATES.get(highway, 35)))


def stop_counts(stop_tag: str, at_side_road: bool) -> bool:
    """Whether a stop sign slows this road. One where a side road meets it is
    most likely the side road's, unless it's an all-way stop."""
    return not (at_side_road and stop_tag != "all")


def quiet_from_traffic(aadt: float) -> float:
    """Quiet score from daily traffic: traffic counts beat road class for how quiet a road is."""
    return 100.0 * float(np.clip((6000 - aadt) / 5500, 0, 1))


def smoothed_climb(elev: np.ndarray) -> tuple[np.ndarray, float, float]:
    """Elevation with its noise averaged out, and the total climb and descent (m)."""
    k = ELEVATION_SMOOTHING
    if len(elev) > k:
        padded = np.pad(elev, (k // 2, k // 2), mode="edge")
        elev_s = np.convolve(padded, np.ones(k) / k, mode="valid")
    else:
        elev_s = elev
    dz = np.diff(elev_s)
    return elev_s, float(dz[dz > 0].sum()), float(-dz[dz < 0].sum())


def elevation_score(climb: float, descent: float, km: float, scale: float) -> float:
    return g.saturate((climb + descent) / km, scale)
