"""Pavement measured in the 2025 federal edition goes on top of 2024's (plan 166)."""

import json
from pathlib import Path
from urllib.parse import unquote_plus

import numpy as np
import pytest
import shapely
from shapely.strtree import STRtree

from pipeline import hpms
from pipeline.config import Region, load_region
from pipeline.score_parts import same_way


def test_the_newest_measurement_counts():
    new, old = {"iri": 80, "cracking_percent": None}, {"iri": 190, "cracking_percent": 12, "rutting": 0.1}
    assert hpms.newest(new, old, "iri") == 80
    assert hpms.newest(new, old, "cracking_percent") == 12  # not in the new one: the old one still counts
    assert hpms.newest(None, old, "rutting") == 0.1
    assert hpms.newest({"iri": 0}, old, "iri") == 190       # 0 is no measurement
    assert hpms.newest({"cracking_percent": 0}, old, "cracking_percent") == 0  # no cracks is
    assert hpms.newest(None, None, "iri") is None


def region(tmp_path, monkeypatch) -> Region:
    monkeypatch.setattr(Region, "raw_dir", property(lambda self: tmp_path))
    return load_region("ri")


def test_only_measured_sections_come_down(tmp_path, monkeypatch):
    asked = []
    line = {"type": "LineString", "coordinates": [[-71.5, 41.5], [-71.49, 41.5]]}

    def get(url, tries=9):
        asked.append(unquote_plus(url))
        if "count(" in asked[-1]:
            return [{"n": "1"}]
        return {"features": [{"geometry": line, "properties": {"iri": "95.0", "rutting": None}}]}

    monkeypatch.setattr(hpms, "_get", get)
    r = region(tmp_path, monkeypatch)
    hpms.download_newer(r)
    got = json.loads(Path(hpms.newer_path(r, "RI")).read_text(encoding="utf-8"))["features"]
    assert got == [{"type": "Feature", "geometry": line, "properties": {"iri": 95, "cracking_percent": None, "rutting": None}}]
    assert all("6uzi-vq42" in u and "stateid=44" in u and "(iri > 0 OR " in u for u in asked)
    hpms.download_newer(r)
    assert len(asked) == 2  # saved: not asked for again


def test_a_short_download_isnt_saved(tmp_path, monkeypatch):
    monkeypatch.setattr(hpms, "_get", lambda url, tries=9: [{"n": "5"}] if "count" in url else {"features": []})
    r = region(tmp_path, monkeypatch)
    with pytest.raises(RuntimeError):
        hpms.download_newer(r)
    assert not hpms.newer_path(r, "RI").exists()


def test_a_crossing_isnt_matched():
    road = np.column_stack([np.linspace(0, 1000, 21), np.zeros(21)])
    lines = np.array([shapely.LineString([(500, -300), (500, 300)]), shapely.LineString([(1000, 6), (0, 6)])], dtype=object)
    assert same_way(lines[:1], STRtree(lines[:1]), road, 12) == [None] * 20
    assert same_way(lines, STRtree(lines), road, 12) == [1] * 20  # drawn the other way round still counts
