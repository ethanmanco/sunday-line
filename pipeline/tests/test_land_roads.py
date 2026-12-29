"""Dirt roads the map calls tracks (plan 175): in only where a forest or park keeps them for the public."""

import gzip
import json

import numpy as np
import pytest
from pyproj import Transformer

from pipeline import land_roads
from pipeline.config import load_scoring
from pipeline.land_roads import LandRoads, _area, admit, forest_level, forest_paved, high_clearance, park_class, tagged_open
from pipeline.osm_read import OsmData

FWD = Transformer.from_crs(4326, 32611, always_xy=True)
PAVED = load_scoring()["surface"]["paved_values"]
LON, LAT = -117.0, 36.8
PARK = [["DEVA", "Death Valley National Park", [[[LON - 0.1, LAT + 0.5], [LON + 0.1, LAT + 0.5], [LON + 0.1, LAT + 0.7], [LON - 0.1, LAT + 0.7], [LON - 0.1, LAT + 0.5]]]]]


def line(dlat=0.0, a=0.0, b=0.03):
    return [[LON + a, LAT + dlat], [LON + b, LAT + dlat]]


def proj(ll):
    return np.column_stack(FWD.transform(ll[:, 0], ll[:, 1]))


@pytest.fixture
def land(tmp_path, monkeypatch):
    def make(forest=(), park_roads=(), listed=None):
        monkeypatch.setattr(land_roads, "path", lambda kind: tmp_path / f"{kind}.gz")
        for kind, rows in (("forest", forest), ("park_roads", park_roads), ("parks", PARK)):
            (tmp_path / f"{kind}.gz").write_bytes(gzip.compress(json.dumps(list(rows)).encode()))
        return LandRoads((-118, 36, -116, 38), FWD, listed)
    return make


def let_in(land, dlat=0.0, **tags):
    osm = OsmData()
    lon = np.linspace(LON, LON + 0.03, 31)
    osm.tracks[7] = {"highway": "track", "nodes": np.arange(31), "lonlat": np.column_stack([lon, np.full(31, LAT + dlat)]),
                     "tags": {"name": "Some Road", **{k.replace("__", ":"): v for k, v in tags.items()}}}
    admit(osm, land, proj, PAVED)
    return osm.ways.get(7)


def test_a_forest_road_kept_for_passenger_cars_gets_in(land):
    assert let_in(land([[3, 0, line()]]))
    assert not let_in(land([[2, 0, line()]]))          # high clearance vehicles
    assert not let_in(land())                          # nobody says anything
    assert not let_in(land([[3, 0, line(b=0.01)]]))    # only a third of it
    assert not let_in(land([[3, 1, line()]]))          # the forest calls it paved


def test_a_rough_or_paved_track_stays_out_whatever_the_forest_says(land):
    idx = land([[4, 0, line()]])
    assert not let_in(idx, smoothness="very_bad") and not let_in(idx, tracktype="grade4") and not let_in(idx, surface="asphalt")
    assert not let_in(idx, **{"4wd_only": "yes"})
    assert let_in(idx, smoothness="bad", surface="gravel")


def test_a_crossing_forest_road_does_not_count(land):
    assert not let_in(land([[4, 0, [[LON + 0.015, LAT - 0.01], [LON + 0.015, LAT + 0.01]]]]))


def test_a_park_road_needs_the_park_or_the_map_to_say_cars(land):
    idx = land(listed={"DEVA": ["Listed Road"]})
    assert not let_in(idx, 0.6)
    assert let_in(idx, 0.6, ref__US__NPS="DEVA-503")
    assert let_in(idx, 0.6, name="Titus Canyon Road", access="permissive", smoothness="bad", tracktype="grade3")
    assert not let_in(idx, 0.6, name="Sullivan Fire Road", access="yes", tracktype="grade2")
    assert not let_in(idx, 0.6, access="yes")          # may only mean people on foot
    assert let_in(idx, 0.6, name="Listed Road")
    assert let_in(idx, 0.6, ref__US__NPS="DEVA-1", smoothness="very_bad")   # in, and marked high clearance
    assert not let_in(idx, 0.6, name="Listed Road", smoothness="horrible")  # four-wheel drive only
    assert not let_in(idx, 0.0, ref__US__NPS="DEVA-503")  # outside the park


def test_an_island_park_with_no_cars_gets_none(land, monkeypatch):
    monkeypatch.setattr(land_roads, "NO_CARS", {"DEVA"})
    assert not let_in(land(), 0.6, ref__US__NPS="DEVA-503")


def test_the_parks_own_record_wins(land):
    here = line(0.6)
    assert let_in(land(park_roads=[["Local", 0, here]]), 0.6)
    for kind in ("4WD", "Service", "Private"):
        assert not let_in(land(park_roads=[[kind, 0, here]]), 0.6, motor_vehicle="yes")


def test_a_missing_surface_is_the_agencys_word(land):
    idx = land([[3, 0, line()]])
    w = let_in(idx)
    assert w["tags"]["surface"] == "unpaved" and w["surface_from_agency"]
    w = let_in(idx, surface="gravel")
    assert w["tags"]["surface"] == "gravel" and not w["surface_from_agency"]


def test_reading_the_records():
    assert forest_level({"oper_maint_level": "3 - SUITABLE FOR PASSENGER CARS"}) == 3 and forest_level({"oper_maint_level": None}) is None
    assert forest_paved({"surface_type": "AC - ASPHALT"}) and not forest_paved({"surface_type": "AGG - CRUSHED AGGREGATE OR GRAVEL"})
    assert park_class({"RDCLASS": None, "RDSTATUS": "Existing"}) == "Unknown" and park_class({"RDCLASS": "Local", "RDSTATUS": "Decommissioned"}) is None
    assert high_clearance({"smoothness": "very_bad"}) and not high_clearance({"smoothness": "bad"})
    assert tagged_open({"motor_vehicle": "yes", "name": "X Trail"}) and not tagged_open({"name": "X Road", "tracktype": "grade1"})


def test_a_hole_in_a_park_is_not_the_park():
    ring = lambda r: [[-r, -r], [r, -r], [r, r], [-r, r], [-r, -r]]  # noqa: E731
    area = _area([ring(2), ring(1)])
    assert area.area == pytest.approx(12)


def test_no_download_stops_the_build(tmp_path, monkeypatch):
    monkeypatch.setattr(land_roads, "path", lambda kind: tmp_path / "none.gz")
    with pytest.raises(FileNotFoundError):
        LandRoads((-118, 36, -116, 38), FWD)
