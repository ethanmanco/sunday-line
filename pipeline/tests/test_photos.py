import math
import random

import numpy as np

from pipeline.photos import ACROSS_M, HALF_M, SIZE, along, empty, pick, profile, surface_of


def road_clip(way: float, half_width: float = 3.0, shift: float = 0.0) -> np.ndarray:
    """A made-up clip: a road of brightness 200 on ground of 50, heading `way`, `shift` m to the right of center."""
    px = 2 * HALF_M / SIZE
    c = (np.arange(SIZE) + 0.5) * px - HALF_M
    east, north = np.meshgrid(c, -c)
    across = east * math.cos(way) - north * math.sin(way)
    return np.where(np.abs(across - shift) <= half_width, 200.0, 50.0)[None].repeat(4, axis=0)


def test_profile_finds_the_road_whichever_way_it_runs():
    for deg in (0, 30, 90, 135, 200, 315):
        red = profile(road_clip(math.radians(deg)), math.radians(deg))["c"][0]
        assert len(red) == 2 * ACROSS_M + 1
        assert red[ACROSS_M] == 200, deg
        assert red[0] == red[-1] == 50, deg
        assert red == red[::-1] or abs(red.index(200) - red[::-1].index(200)) <= 1, deg


def test_right_is_right():
    # Heading north, 8 m to the right is east.
    red = profile(road_clip(0.0, shift=8.0), 0.0)["c"][0]
    assert red[ACROSS_M + 8] == 200 and red[ACROSS_M - 8] == 50
    # Heading east, 8 m to the right is south.
    way = math.radians(90)
    red = profile(road_clip(way, shift=8.0), way)["c"][0]
    assert red[ACROSS_M + 8] == 200 and red[ACROSS_M - 8] == 50


def test_along_gives_directions_and_skips_the_ends():
    east = along([[-94.0, 32.0], [-93.99, 32.0]])
    assert len(east) == 6
    assert all(abs(math.degrees(w) - 90) < 0.01 for _, _, w in east)
    assert east[0][0] > -94.0 + 0.0007 and east[-1][0] < -93.99 - 0.0007
    assert all(abs(math.degrees(w)) < 0.01 for _, _, w in along([[-94.0, 32.0], [-94.0, 32.01]]))


def test_along_survives_repeated_points():
    assert len(along([[-94.0, 32.0], [-94.0, 32.0], [-93.99, 32.0]])) == 6
    assert along([[-94.0, 32.0], [-94.0, 32.0]]) == []


def test_empty():
    assert empty(np.zeros((4, 4, 4))) and not empty(np.arange(64.0).reshape(4, 4, 4))


def test_surface_of():
    assert surface_of({"surface_shares": {"unpaved": 0.9}}) == 1
    assert surface_of({"surface_shares": {"paved": 0.8}}) == 0
    assert surface_of({"surface_shares": {"paved": 0.5, "untagged": 0.5}}) is None
    assert surface_of({}) is None


def feat(rid, surface=None, keeper="county", lon=-94.0):
    shares = {surface: 1.0} if surface else {"untagged": 1.0}
    return {"geometry": {"coordinates": [[lon, 32.0], [lon + 0.01, 32.0]]},
            "properties": {"id": rid, "mid": [lon, 32.0], "maintained_by": keeper, "surface_shares": shares}}


def test_pick_takes_waiting_roads_and_learns_from_tagged_ones():
    feats = [feat("w"), feat("g", "unpaved"), feat("p", "paved"), feat("state", "paved", keeper="state"), feat("no")]
    jobs = pick(feats, {"w"}, random.Random(1))
    assert {j["id"]: (j["y"], j["wait"]) for j in jobs} == {"w": (None, True), "g": (1, False), "p": (0, False)}


def test_pick_prefers_learning_roads_near_the_waiting_ones():
    feats = [feat("w")] + [feat(f"g{i}", "unpaved", lon=-94 + i * 0.01) for i in range(200)]
    got = {j["id"] for j in pick(feats, {"w"}, random.Random(1)) if j["y"] == 1}
    assert len(got) == 60 and {f"g{i}" for i in range(30)} <= got
