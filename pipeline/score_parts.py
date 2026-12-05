"""Scoring rules the national build and the on-request scorer share (13.25).

The two scored roads with separate copies of the same rules, and the copies had
drifted apart, so a road scored on request could come out different from the
same road in the national data. Each rule lives here once, as the build has
it. The build's output does not change; the on-request scorer's does.
"""

from __future__ import annotations

import numpy as np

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


def fhwa_limit(speed_limit: float | None) -> float | None:
    """A posted limit the state DOT reported to FHWA, if it looks real."""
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
