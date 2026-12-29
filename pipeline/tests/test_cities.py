"""The city pages' road lists (cities.json, plan 168)."""
from __future__ import annotations

import json

from pipeline import polyline
from pipeline.cities import CITIES, KEEP, CityRoads, city_lists, known_near, load_places, towns_near

HOME = (-82.55, 35.57)
CITY = {"name": "Asheville", "st": "NC", "lng": HOME[0], "lat": HOME[1]}


def road(rid, overall, north_mi=0.0, name=None, twisty=70, state="North Carolina"):
    """A 2 mile road that starts `north_mi` miles north of town and runs away from it."""
    lat = HOME[1] + north_mi / 69.05
    line = [(HOME[0], lat), (HOME[0], lat + 2 / 69.05)]
    return {"id": rid, "name": name or f"Road {rid}", "ref": None, "near": "Town", "state": state, "length_m": 3200,
            "speed": {"min": 35, "max": 35, "units": "mph", "source": "posted"},
            "scores": {"overall": overall, "twisty": twisty, "pavement": 60, "pavement_known": 0},
            "start": list(line[0]), "end": list(line[1]), "bbox": [HOME[0], line[0][1], HOME[0], line[1][1]],
            "line": polyline.encode(line)}


def names(index, ids):
    return [index.roads[j]["id"] for j in ids]


def test_stays_close_when_there_are_enough_great_roads():
    near = [road(f"n{i:02}", 85, i) for i in range(KEEP)]
    index = CityRoads(near + [road("far", 99, 45)])
    radius, ids, total = index.picks(*HOME)
    assert radius == 35 and total == KEEP and "far" not in names(index, ids)


def test_goes_further_out_for_good_roads():
    index = CityRoads([road(f"n{i:02}", 72, i) for i in range(10)] + [road(f"m{i:02}", 75, 40 + i * .5) for i in range(10)])
    assert index.picks(*HOME)[0] == 50
    index = CityRoads([road(f"n{i:02}", 60, i) for i in range(KEEP)] + [road("far", 90, 70)])
    radius, ids, _ = index.picks(*HOME)
    assert radius == 75 and names(index, ids)[0] == "far"


def test_a_closer_road_gets_a_small_edge_but_the_list_is_by_overall():
    index = CityRoads([road("far", 80, 45), *(road(f"n{i:02}", 72, 2) for i in range(KEEP))])
    ids = names(index, index.picks(*HOME)[1])
    assert "far" not in ids  # 80 less 9 for the drive is under 72 next door
    index = CityRoads([road("far", 90, 45), *(road(f"n{i:02}", 72, 2) for i in range(KEEP))])
    assert names(index, index.picks(*HOME)[1])[0] == "far"


def test_one_stretch_of_a_road_is_enough():
    index = CityRoads([road("a", 80, 5, "US 16 (US 16)"), road("b", 78, 9, "US 16"), road("c", 70, 3, "US 16", state="Tennessee")])
    assert names(index, index.picks(*HOME)[1]) == ["a", "c"]


def test_miles_and_direction():
    index = CityRoads([road("a", 80, 12.2), road("b", 80, -22.4)])
    assert index.way_to(*HOME, index.at["a"]) == (12, "north")
    assert index.way_to(*HOME, index.at["b"]) == (20, "south")


def test_named_roads_that_missed_the_list():
    rs = [road("a", 80, 5), road("d1", 60, 20), road("d2", 66, 30), road("far", 90, 200)]
    index = CityRoads(rs)
    named = [{"names": ["The Dragon", "Dragon"], "roads": [["d1"], ["d2"], ["gone"]]}, {"names": ["Listed"], "roads": [["a"]]}, {"names": ["Far"], "roads": [["far"]]}]
    assert known_near(index, named, CITY, 50, [index.at["a"]]) == [["d2", 30, "north", "The Dragon"]]


def test_file_holds_each_road_once():
    rs = [road(f"n{i:02}", 85 - i, i) for i in range(16)]
    out = city_lists(rs, [CITY, {**CITY, "name": "Next Door", "lat": 35.6}], [], [])
    assert [c["name"] for c in out["cities"]] == ["Asheville", "Next Door"]
    assert len(out["roads"]) == 16 and out["cities"][0]["state"] == "North Carolina"
    assert out["cities"][0]["roads"][0] == ["n00", 0, "north"]


def test_towns_are_spread_out():
    places = [["Asheville", "NC", *HOME, 9], ["Big", "NC", -82.0, 35.57, 8], ["Beside Big", "NC", -82.02, 35.6, 7], ["Nashville-Davidson", "TN", -82.55, 36.1, 6], ["Too Far", "NC", -80, 35.57, 5]]
    assert [t[0] for t in towns_near(places, CITY, 50)] == ["Big", "Nashville"]


def test_the_chosen_cities():
    cities = json.loads(CITIES.read_text(encoding="utf-8"))["cities"]
    assert len({(c["name"], c["st"]) for c in cities}) == len(cities) > 200
    assert {"Asheville", "Knoxville", "Kerrville", "Los Angeles"} <= {c["name"] for c in cities}
    assert len(load_places()) > 1000
