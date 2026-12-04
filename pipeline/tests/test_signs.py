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
