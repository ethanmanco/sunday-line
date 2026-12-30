"""The shared scoring rules (13.25) give what the build's own copies gave."""

import numpy as np

from pipeline import geometry as g
from pipeline.score_parts import (
    elevation_score, estimated_limit, fhwa_limit, quiet_from_traffic, smoothed_climb, stop_counts,
)


def test_fhwa_limit_keeps_real_limits_only():
    assert fhwa_limit(55) == 55.0
    assert fhwa_limit(10) == 10.0 and fhwa_limit(85) == 85.0
    for bad in (None, 0, 5, 9, 86, 999):
        assert fhwa_limit(bad) is None
    assert fhwa_limit(85, "tertiary") is None and fhwa_limit(80, "motorway") == 80.0 and fhwa_limit(75, "secondary") == 75.0


def test_estimated_limit_matches_the_state_files():
    assert estimated_limit("primary") == 55
    assert estimated_limit("secondary") == 55
    assert estimated_limit("tertiary") == 45
    assert estimated_limit("unclassified") == 35
    assert estimated_limit("residential") == 25
    assert estimated_limit("track") == 35


def test_stop_signs():
    assert stop_counts("", at_side_road=False)
    assert stop_counts("minor", at_side_road=False)
    assert not stop_counts("", at_side_road=True)
    assert not stop_counts("minor", at_side_road=True)
    assert stop_counts("all", at_side_road=True)


def test_quiet_from_traffic():
    assert quiet_from_traffic(500) == 100.0
    assert quiet_from_traffic(6000) == 0.0
    assert quiet_from_traffic(20000) == 0.0
    assert abs(quiet_from_traffic(3250) - 50.0) < 1e-9


def _old_build_smoothing(elev, km, scale):
    # The build's inline code before 13.25, kept here to pin the shared one to it.
    k = 5
    if len(elev) > k:
        padded = np.pad(elev, (k // 2, k // 2), mode="edge")
        elev_s = np.convolve(padded, np.ones(k) / k, mode="valid")
    else:
        elev_s = elev
    dz = np.diff(elev_s)
    climb = float(dz[dz > 0].sum())
    descent = float(-dz[dz < 0].sum())
    return elev_s, climb, descent, g.saturate((climb + descent) / km, scale)


def test_smoothed_climb_is_the_builds():
    rng = np.random.default_rng(3)
    for n in (2, 4, 5, 6, 40, 500):
        elev = np.cumsum(rng.normal(0, 3, n)) + 200
        want = _old_build_smoothing(elev, 7.5, 40.0)
        elev_s, climb, descent = smoothed_climb(elev)
        assert np.array_equal(elev_s, want[0])
        assert climb == want[1] and descent == want[2]
        assert elevation_score(climb, descent, 7.5, 40.0) == want[3]


def test_a_side_street_joining_barely_interrupts_a_road():
    from pipeline.config import load_scoring
    from pipeline.score_parts import junction_weight, road_rank

    fl = load_scoring()["flow"]
    tertiary = road_rank("tertiary")
    assert junction_weight(road_rank("residential"), tertiary, fl) < junction_weight(road_rank("tertiary"), tertiary, fl)
    assert junction_weight(road_rank("tertiary_link"), tertiary, fl) == fl["junction_same"]
    assert junction_weight(road_rank("primary"), tertiary, fl) == fl["junction_bigger"] == 1.0
    # South Lakeshore Drive: 19 side streets, no stops, 8 km.
    from pipeline.geometry import decay
    assert 75 <= decay(19 * fl["junction_smaller"] / 8.0, fl["scale"]) < 100
