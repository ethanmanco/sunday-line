"""Speed limit signs (13.28): a sign counts only for its own road."""

import json

import numpy as np
from pyproj import Transformer

from pipeline import signs
from pipeline.signs import SignIndex, norm, road_names, sign_names


def test_names_match_across_spellings():
    assert norm("Turner-Robbins Road") == norm("TURNER-ROBBINS RD")
    assert sign_names("031_TURNER-ROBBINS RD_1_1_010") == {"TURNER ROBBINS RD"}
    assert "LA 1" in road_names({"ref": "LA 1"})
    assert "HWY 11" in road_names({"ref": "LA 11"})
    assert sign_names("") == set()


def test_a_sign_sets_its_own_roads_limit_only(tmp_path, monkeypatch):
    fwd = Transformer.from_crs(4326, 26915, always_xy=True)
    # A road running east along 31 N, and two signs beside it: one its own, one a side street's.
    lon0, lat = -92.5, 31.0
    data = [
        {"r": "031_HARRIS RD_1_1_010", "v": 35, "y": 2018, "x": lon0 + 0.005, "lat": lat + 0.00005},
        {"r": "031_OAK ST_1_1_010", "v": 25, "y": 2018, "x": lon0 + 0.02, "lat": lat + 0.00005},
    ]
    monkeypatch.setattr(signs, "path", lambda st: tmp_path / "la.json")
    (tmp_path / "la.json").write_text(json.dumps(data))
    idx = SignIndex(["Louisiana"], ["Louisiana"], fwd)
    lons = np.linspace(lon0, lon0 + 0.03, 31)
    x, y = fwd.transform(lons, np.full(len(lons), lat))
    pxy = np.column_stack([x, y])
    pcum = np.concatenate([[0.0], np.cumsum(np.hypot(*np.diff(pxy, axis=0).T))])
    tags = [{"name": "Harris Road"}] * (len(pxy) - 1)
    got = idx.for_road(pxy, pcum, tags)
    assert set(got) == {35}  # the side street's 25 never counts
    # Turned off: nothing.
    assert not SignIndex(["Louisiana"], [], fwd)


def test_a_lone_lower_sign_only_covers_its_zone(tmp_path, monkeypatch):
    from pipeline.signs import ZONE_M, lone_lower

    near = [0, 100, 1000, 1100]
    assert lone_lower([45, 45, 25, 45], 2, near) and not lone_lower([45, 25, 25], 1, [0, 500, 600])
    assert not lone_lower([55, 45, 35], 1, [0, 500, 1000])
    assert lone_lower([45, 35, 35, 45], 1, [0, 500, 650, 2000])       # a zone signed both ways, 150 m long
    assert not lone_lower([45, 35, 35, 45], 1, [0, 500, 2000, 2500])  # a town zone signed at both ends, 1.5 km
    fwd = Transformer.from_crs(4326, 26915, always_xy=True)
    lon0, lat = -92.5, 31.0
    # 45 at each end, one 25 in the middle, 3 km of road.
    data = [{"r": "031_HARRIS RD_1_1_010", "v": v, "y": 2018, "x": lon0 + dx, "lat": lat + 0.00005}
            for v, dx in ((45, 0.001), (25, 0.0158), (45, 0.0305))]
    monkeypatch.setattr(signs, "path", lambda st: tmp_path / "la.json")
    (tmp_path / "la.json").write_text(json.dumps(data))
    idx = SignIndex(["Louisiana"], ["Louisiana"], fwd)
    lons = np.linspace(lon0, lon0 + 0.0315, 64)
    x, y = fwd.transform(lons, np.full(len(lons), lat))
    pxy = np.column_stack([x, y])
    pcum = np.concatenate([[0.0], np.cumsum(np.hypot(*np.diff(pxy, axis=0).T))])
    got = idx.for_road(pxy, pcum, [{"name": "Harris Road"}] * (len(pxy) - 1))
    seg = np.diff(pcum)
    at25 = sum(L for L, v in zip(seg, got) if v == 25)
    assert 0 < at25 <= 2 * ZONE_M + 60  # was about 1.5 km


def test_a_town_zone_signed_at_both_ends_covers_the_town(tmp_path, monkeypatch):
    fwd = Transformer.from_crs(4326, 26915, always_xy=True)
    lon0, lat = -92.5, 31.0
    # 45 outside, a 35 sign at each end of a 1.5 km town, 45 again after (3 km of road).
    data = [{"r": "031_HARRIS RD_1_1_010", "v": v, "y": 2018, "x": lon0 + dx, "lat": lat + 0.00005}
            for v, dx in ((45, 0.001), (35, 0.008), (35, 0.0237), (45, 0.0305))]
    monkeypatch.setattr(signs, "path", lambda st: tmp_path / "la.json")
    (tmp_path / "la.json").write_text(json.dumps(data))
    idx = SignIndex(["Louisiana"], ["Louisiana"], fwd)
    lons = np.linspace(lon0, lon0 + 0.0315, 64)
    x, y = fwd.transform(lons, np.full(len(lons), lat))
    pxy = np.column_stack([x, y])
    pcum = np.concatenate([[0.0], np.cumsum(np.hypot(*np.diff(pxy, axis=0).T))])
    got = idx.for_road(pxy, pcum, [{"name": "Harris Road"}] * (len(pxy) - 1))
    mids = (pcum[:-1] + pcum[1:]) / 2
    town = [v for m, v in zip(mids, got) if pcum[-1] * 0.35 < m < pcum[-1] * 0.65]
    assert town and all(v == 35 for v in town)
