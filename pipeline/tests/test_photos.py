import math
import random

import numpy as np

from pipeline.photos import (ACROSS_M, CUT, HALF_M, REASON, SIZE, along, empty, facts, flag, pick, point_features, profile,
                             road_features, state_cut, surface_of, with_neighbors)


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


def spot(road=180, ground=60, at=0):
    """A made-up profile: a bare road 5 m wide `at` m right of the line, green ground beside it."""
    i = np.arange(-ACROSS_M, ACROSS_M + 1)
    on = np.abs(i - at) <= 2
    red = np.where(on, road, ground)
    nir = np.where(on, road, 3 * ground)  # plants are bright in infrared
    return {"c": [red.tolist(), red.tolist(), red.tolist(), nir.tolist()], "sd": [5.0] * len(i)}


def test_point_features_find_the_road_off_the_line():
    f = point_features(spot(at=4))
    assert f["off"] == 4 and f["br"] == 180 and f["nd"] == 0
    assert f["dbr"] == 120 and not f["dark"]
    assert point_features(spot(road=30, ground=30))["dark"]


def test_facts_are_numbers_even_for_a_bare_road():
    bare, full = facts({}), facts({"highway": "tertiary", "maintained_by": "county", "traffic_aadt": 400, "homes_per_km": 3.0,
                                   "built_share": 0.02, "osm_name": "Forest Service Road 12", "ref": "FS 12", "length_m": 5000,
                                   "curve_m_per_km": 200, "scenery": {"forest": 0.9, "protected": 1.0}, "elev_max_m": 900,
                                   "interruptions": {"per_km": 0.2}})
    assert len(bare) == len(full) and np.isfinite(bare).all() and np.isfinite(full).all()


def test_a_state_uses_the_lowest_cut_that_is_right_often_enough():
    p = np.array([0.72] * 4 + [0.82] * 10)
    assert state_cut(p, np.array([1] * 14)) == 0.7
    assert state_cut(p, np.array([0] * 4 + [1] * 10)) == 0.75
    assert state_cut(p, np.array([1] * 4 + [0] * 10)) is None
    assert state_cut(np.array([0.1]), np.array([1])) is None


def test_road_features_need_two_photos():
    assert road_features([None, spot(), None]) is None
    v = road_features([spot(), None, spot(), spot(at=2)])
    assert len(v) == 24 + 12 + 1 and v[-1] == 0.5


def test_neighbors_come_from_other_squares(monkeypatch):
    import pipeline.photos

    monkeypatch.setattr(pipeline.photos, "NEIGHBORS", 1)
    X =np.array([[0.0] * 24, [1.0] * 24, [5.0] * 24, [9.0] * 24])
    y = np.array([-1, 1, 0, 0])
    # Road 3 is next to road 0, but in the same 0.2 degree square, so it isn't used.
    mid = np.array([[-94.01, 32.01], [-94.3, 32.3], [-94.5, 32.5], [-94.02, 32.02]])
    out = with_neighbors(X, y, mid)
    assert out.shape == (4, 24 * 3)
    assert out[0, 24] == -5 and out[0, 48] == -1  # paved neighbor 5, gravel neighbor 1


def test_flag_marks_sure_waiting_roads_and_can_run_again():
    def r(rid, category="unsure", checked=None):
        return {"id": rid, "category": category, "checked": checked, "excluded": ["county road: pavement not confirmed (needs a check)"]}

    def driver(rid, measured):
        return {"id": rid, "category": "drivers", "checked": None, "excluded": [], "pavement": {"measured": measured}}

    data = {"roads": [r("sure"), r("unsure"), r("checked", checked="good"), driver("measured", True),
                      driver("unmeasured", False), r("gravel", "gravel")]}
    scores = {"sure": CUT, "unsure": CUT - 0.01, "checked": 0.99, "measured": 0.99, "unmeasured": 0.9, "gravel": 0.99}
    for _ in range(2):
        assert flag(data, scores) == 2
        got = {x["id"]: bool(x["excluded"]) and x["excluded"][0] == REASON for x in data["roads"]}
        assert got == {"sure": True, "unsure": False, "checked": False, "measured": False, "unmeasured": True, "gravel": False}
        assert data["roads"][0]["excluded"][1:] == ["county road: pavement not confirmed (needs a check)"]
        assert data["roads"][0]["category"] == "unsure"
        # A driver's road nobody measured that looks like gravel waits for a check; one measured paved stays.
        assert [x["category"] for x in data["roads"][3:5]] == ["drivers", "unsure"]
    # A newer reading that's less sure takes the flag off, and the driver's road goes back.
    assert flag(data, {}) == 0 and all(REASON not in x["excluded"] for x in data["roads"])
    assert data["roads"][4]["category"] == "drivers" and data["roads"][0]["category"] == "unsure"


def test_a_wider_run_tops_up_roads_to_learn_from(monkeypatch):
    import pipeline.photos

    monkeypatch.setattr(pipeline.photos, "LEARN_MIN", 4)

    def feat(rid, kind):
        shares = {"wait": {"untagged": 1.0}, "gravel": {"unpaved": 1.0}, "paved": {"paved": 1.0}}[kind]
        return {"properties": {"id": rid, "mid": [-94.0, 32.0], "surface_shares": shares}, "geometry": {"coordinates": []}}

    feats = [feat("w", "wait")] + [feat(f"g{i}", "gravel") for i in range(6)] + [feat(f"p{i}", "paved") for i in range(6)]
    first = pick(feats, {"w"}, random.Random(1))
    assert sorted(r["id"][0] for r in first) == ["g"] * 4 + ["p"] * 4 + ["w"]
    # Three gravel and four paved already read: one more gravel, no paved, and none read twice.
    read = {"g0", "g1", "g2", "p0", "p1", "p2", "p3"}
    again = pick(feats, {"w"}, random.Random(1), {1: 3, 0: 4}, read)
    assert sorted(r["id"][0] for r in again) == ["g", "w"]
    assert not {r["id"] for r in again} & read


def test_waits_reads_unmeasured_drivers_roads_but_not_back_roads():
    from pipeline.photos import waits
    from pipeline.rules import BACK_ROAD

    def r(**kw):
        base = dict(id="a", category="drivers", excluded=[], checked=None, scores={"overall": 80},
                    pavement={"measured": False})
        base.update(kw)
        return base
    untagged = {"a"}
    assert waits(r(), untagged, 60, 70)
    assert not waits(r(scores={"overall": 65}), untagged, 60, 70)
    assert not waits(r(pavement={"measured": True}), untagged, 60, 70)
    assert not waits(r(), set(), 60, 70)  # its surface is on the map
    assert not waits(r(checked="good"), untagged, 60, 70)
    assert waits(r(category="unsure", scores={"overall": 62}), untagged, 60, 70)
    assert not waits(r(category="unsure", excluded=[BACK_ROAD]), untagged, 60, 70)
    assert not waits(r(category="other"), untagged, 60, 70)
