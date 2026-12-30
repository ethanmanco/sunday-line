"""State speed limits (plan 172): they fill in what nothing else has, and a legal limit is never called posted."""

import gzip
import json

import numpy as np
import pytest
import shapely
from pyproj import Transformer

from pipeline import limits, signs
from pipeline.config import load_scoring
from pipeline.limits import SOURCES, LimitIndex, bridge_gaps, number, pieces
from pipeline.signs import SignIndex, nearest_ways, sign_limit

FWD = Transformer.from_crs(4326, 26917, always_xy=True)
LON, LAT = -82.5, 35.5


def road(n=31, dlat=0.0):
    x, y = FWD.transform(np.linspace(LON, LON + 0.03, n), np.full(n, LAT + dlat))
    pxy = np.column_stack([x, y])
    return pxy, np.hypot(*np.diff(pxy, axis=0).T)


def index(tmp_path, monkeypatch, state, rows):
    monkeypatch.setattr(limits, "path", lambda st: tmp_path / "l.json.gz")
    (tmp_path / "l.json.gz").write_bytes(gzip.compress(json.dumps(rows).encode()))
    return LimitIndex([state], [state], FWD)


def line(a, b, dlat=0.0):
    return [[LON + a, LAT + dlat], [LON + b, LAT + dlat]]


def test_virginia_keeps_its_own_records_and_calls_55_the_legal_limit(tmp_path, monkeypatch):
    assert SOURCES["Virginia"].where == "SPEED_LIMIT_SOURCE IN ('SPS','RNS')" and "Virginia" in limits.enabled()
    idx = index(tmp_path, monkeypatch, "Virginia", [[55.0, 0, line(-0.001, 0.01)], [45.0, 0, line(0.01, 0.031)]])
    pxy, L = road()
    out = idx.for_road(pxy, L, L < 0)
    assert out[2] == (55.0, True, "VDOT") and out[20] == (45.0, False, "VDOT")


def test_only_limits_that_look_real():
    assert [number(v) for v in (None, 0, 5, 25, 37, 55, 99)] == [None, None, None, 25, None, 55, None]


def test_north_carolina_says_which_limits_may_be_the_legal_one(tmp_path, monkeypatch):
    idx = index(tmp_path, monkeypatch, "North Carolina", [[55.0, 0, line(-0.001, 0.01)], [45.0, 0, line(0.01, 0.02)], [35.0, 0, line(0.02, 0.031)]])
    pxy, L = road()
    out = idx.for_road(pxy, L, np.zeros(len(L), bool))
    assert out[2] == (55.0, True, "NCDOT") and out[15] == (45.0, False, "NCDOT") and out[25] == (35.0, False, "NCDOT")
    assert idx.for_road(pxy, L, np.ones(len(L), bool))[25] == (35.0, True, "NCDOT")  # a town's 35 may be the legal one


def test_maine_marks_its_own_legal_limits():
    rec = lambda v, src: {"attributes": {"SPEED": v, "SPEEDSRC": src}, "geometry": {"paths": [line(0, 0.01)]}}  # noqa: E731
    assert [p[:2] for p in pieces(SOURCES["Maine"], [rec(50, "Posted"), rec(45, "Default"), rec(None, "Posted")])] == [[50.0, 0], [45.0, 1]]


def test_ohios_newest_zone_counts(tmp_path, monkeypatch):
    rec = lambda v, day: {"attributes": {"APPROVED_SPEED": v, "ESTAB_JOURNALIZATION_DT": day}, "geometry": {"paths": [line(-0.001, 0.031)]}}  # noqa: E731
    rows = pieces(SOURCES["Ohio"], [rec(45, 100), rec(35, 900), rec(50, None)])
    pxy, L = road()
    assert {g[0] for g in index(tmp_path, monkeypatch, "Ohio", rows).for_road(pxy, L, L < 0)} == {35.0}


def test_a_crossing_road_is_not_matched(tmp_path, monkeypatch):
    across = [[LON + 0.015, LAT - 0.01], [LON + 0.015, LAT + 0.01]]
    pxy, L = road()
    assert set(index(tmp_path, monkeypatch, "Ohio", [[25.0, 0, across]]).for_road(pxy, L, L < 0)) == {None}


def test_short_gaps_fill_only_between_the_same_limit():
    a, b, L = (45.0, False, "x"), (35.0, False, "x"), np.full(5, 100.0)
    assert bridge_gaps([a, None, None, a, None], L) == [a, a, a, a, None]
    assert bridge_gaps([a, None, None, b, None], L) == [a, None, None, b, None]
    assert bridge_gaps([a, None, None, a, None], L * 2) == [a, None, None, a, None]


def test_a_state_turned_on_but_not_downloaded_stops_the_build(tmp_path, monkeypatch):
    monkeypatch.setattr(limits, "path", lambda st: tmp_path / "none.json.gz")
    monkeypatch.setattr(signs, "path", lambda st: tmp_path / "none.json")
    with pytest.raises(FileNotFoundError):
        LimitIndex(["Ohio"], ["Ohio"], FWD)
    with pytest.raises(FileNotFoundError):
        SignIndex(["Missouri"], ["Missouri"], FWD)


def test_a_sign_over_75_is_a_mistake(tmp_path, monkeypatch):
    at = {"y": 2014, "x": LON, "lat": LAT}
    (tmp_path / "s.json").write_text(json.dumps([{"v": v, **at} for v in (55, 80, 85)]), encoding="utf-8")
    monkeypatch.setattr(signs, "path", lambda st: tmp_path / "s.json")
    assert SignIndex(["Missouri"], ["Missouri"], FWD, ways=lambda: ([], [])).values == [55]


def test_the_words_on_a_sign():
    assert [sign_limit(t) for t in ("SPEED LIMIT 35", "SPEED LIMIT 70 MINIMUM 45", 40, "SPEED LIMIT ##", None, 0, 46)] == [35, 70, 40, None, None, None, None]


def test_a_sign_with_no_road_name_belongs_to_the_closest_road(tmp_path, monkeypatch):
    # Two signs near the junction: one on our road, one just up the side street.
    pxy, L = road()
    x0, y0 = pxy[15]
    side = shapely.LineString([(x0, y0), (x0, y0 + 400)])
    inv = Transformer.from_crs(26917, 4326, always_xy=True)
    at = [inv.transform(x0 - 60, y0 + 5), inv.transform(x0 + 4, y0 + 13)]
    monkeypatch.setattr(signs, "path", lambda st: tmp_path / "s.json")
    (tmp_path / "s.json").write_text(json.dumps([{"v": v, "y": None, "x": p[0], "lat": p[1]} for v, p in zip((45, 25), at)]))
    idx = SignIndex(["Missouri"], ["Missouri"], FWD, ways=lambda: ([7, 8], [shapely.LineString(pxy), side]))
    assert idx.way == [7, 8]
    assert set(idx.for_road(pxy, np.r_[0, np.cumsum(L)], [{}] * len(L), [7] * len(L))) == {45}
    assert nearest_ways(shapely.points([[x0, y0 - 500]]), [7, 8], np.array([shapely.LineString(pxy), side])) == [None]


def test_states_we_may_not_use_are_off():
    cfg = load_scoring()
    on = {*cfg["speed_signs"]["states"], *cfg["state_limits"]["states"]}
    assert not on & {"Texas", "Arizona", "Maryland"}
    assert not set(cfg["speed_signs"]["states"]) & set(cfg["state_limits"]["states"])
