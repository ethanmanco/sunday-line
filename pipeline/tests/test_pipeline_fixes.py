"""Code review fixes to the pipeline (docs/plan.md 13.18)."""
from __future__ import annotations

import dataclasses
import importlib.util
import os
import time
from pathlib import Path

import numpy as np
import pytest

from pipeline import score_line as sl
from pipeline.build import osm_cache_path
from pipeline.config import load_region
from pipeline.files import replace_when_done, write_text
from pipeline.tiles import check_not_shrinking

REPO = Path(__file__).resolve().parents[2]


# ---- files are written whole or not at all ----

def test_write_text_replaces_the_file(tmp_path):
    p = tmp_path / "a.json"
    p.write_text("old", encoding="utf-8")
    write_text(p, "new")
    assert p.read_text(encoding="utf-8") == "new"
    assert [x.name for x in tmp_path.iterdir()] == ["a.json"]


def test_a_stopped_write_keeps_the_old_file(tmp_path):
    p = tmp_path / "export.json"
    p.write_text("old", encoding="utf-8")
    with pytest.raises(RuntimeError):
        with replace_when_done(p, "w", encoding="utf-8") as f:
            f.write("half of the ne")
            raise RuntimeError("stopped")
    assert p.read_text(encoding="utf-8") == "old"
    assert [x.name for x in tmp_path.iterdir()] == ["export.json"]


def test_a_stopped_first_write_leaves_nothing(tmp_path):
    p = tmp_path / "export.json"
    with pytest.raises(RuntimeError):
        with replace_when_done(p, "wb") as f:
            f.write(b"half")
            raise RuntimeError("stopped")
    assert not p.exists()
    assert list(tmp_path.iterdir()) == []


# ---- the OSM cache follows the box and states ----

def test_osm_cache_changes_with_the_box_and_states():
    ri = load_region("ri")
    same = osm_cache_path(ri)
    assert osm_cache_path(dataclasses.replace(ri)) == same
    assert osm_cache_path(dataclasses.replace(ri, bbox=(-72.0, 41.0, -71.0, 42.1))) != same
    assert osm_cache_path(dataclasses.replace(ri, states=["Rhode Island", "Connecticut"])) != same


# ---- tiles stops before replacing a release with much less ----

LAST = {"regions": ["ar", "la", "tx"], "roads": 1000}


def test_tiles_goes_ahead_with_the_same_regions(monkeypatch):
    monkeypatch.delenv("SUNDAY_LINE_ALLOW_SHRINK", raising=False)
    check_not_shrinking(["ar", "la", "tx"], 990, LAST)
    check_not_shrinking(["ar", "la", "ok", "tx"], 1200, LAST)


def test_tiles_stops_when_a_region_is_missing(monkeypatch):
    monkeypatch.delenv("SUNDAY_LINE_ALLOW_SHRINK", raising=False)
    with pytest.raises(SystemExit, match="missing: tx"):
        check_not_shrinking(["ar", "la"], 990, LAST)


def test_tiles_stops_when_a_quarter_of_the_roads_would_go(monkeypatch):
    monkeypatch.delenv("SUNDAY_LINE_ALLOW_SHRINK", raising=False)
    with pytest.raises(SystemExit, match="SUNDAY_LINE_DATA"):
        check_not_shrinking(["ar", "la", "tx"], 700, LAST)


def test_tiles_shrinks_on_purpose(monkeypatch):
    monkeypatch.setenv("SUNDAY_LINE_ALLOW_SHRINK", "1")
    check_not_shrinking(["ar"], 10, LAST)


def test_tiles_goes_ahead_with_no_last_release(monkeypatch):
    monkeypatch.delenv("SUNDAY_LINE_ALLOW_SHRINK", raising=False)
    check_not_shrinking(["ar"], 10, {})


# ---- a member's road waits for a retry when a data service is down ----

def _down(*_a, **_k):
    raise RuntimeError("fetch failed")


def test_federal_road_data_down_is_a_retry(monkeypatch):
    monkeypatch.setattr(sl, "_get", _down)
    with pytest.raises(sl.ServiceDown):
        sl.hpms_sections("TX", (-98.0, 30.0, -97.9, 30.1))


def test_elevation_falls_back_then_waits(monkeypatch):
    pts = np.array([[-98.0, 30.0], [-98.01, 30.01]])
    monkeypatch.setattr(sl, "usgs_elevations", lambda lonlat: None)
    monkeypatch.setattr(sl, "terrarium_elevations", lambda lonlat, z=13: np.array([100.0, 110.0]))
    assert list(sl.elevations(pts)) == [100.0, 110.0]
    # Both services down: USGS gives nothing, then the tiles fail.
    monkeypatch.undo()
    monkeypatch.setattr(sl, "_get", _down)
    with pytest.raises(sl.ServiceDown):
        sl.elevations(pts)


def test_service_down_reads_as_a_connection_problem():
    # score_queue tells the member "Couldn't reach the map data" for these.
    assert issubclass(sl.ServiceDown, ConnectionError)


# ---- run_states builds an export made by older code again ----

def _run_states():
    spec = importlib.util.spec_from_file_location("run_states", REPO / "scripts" / "run_states.py")
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def test_an_export_older_than_the_code_is_stale(tmp_path):
    rs = _run_states()
    code = tmp_path / "build.py"
    export = tmp_path / "export.json"
    code.write_text("x", encoding="utf-8")
    export.write_text("{}", encoding="utf-8")
    now = time.time()
    os.utime(code, (now - 100, now - 100))
    os.utime(export, (now, now))
    assert rs.stale_because(export, [code]) is None
    os.utime(code, (now + 100, now + 100))
    assert rs.stale_because(export, [code]) == code


def test_steps_after_the_export_dont_make_it_stale():
    names = {p.name for p in _run_states().build_inputs()}
    assert "build.py" in names and "scoring.toml" in names and "export.py" in names
    assert not names & {"photos.py", "tiles.py", "scenic.py", "score_line.py"}
