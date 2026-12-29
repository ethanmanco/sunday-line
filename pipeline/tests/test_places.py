"""Where place search puts a town (scripts/build_places.py, plan 169)."""
from __future__ import annotations

import json

from pipeline.cities import CITIES, load_places
from scripts.build_places import downtowns, miles


def node(name, lng, lat, people=None):
    return {"lon": lng, "lat": lat, "tags": {"name": name, **({"population": people} if people else {})}}


def test_a_town_moves_to_its_center():
    places = [["San Francisco", "CA", -123.0322, 37.7272, 836321], ["St. Louis", "MO", -90.2, 38.6, 290000]]
    assert downtowns(places, [node("San Francisco", -122.4075, 37.7879, "873,965"), node("Saint Louis", -90.1994, 38.627)]) == 2
    assert places[0][2:4] == [-122.4075, 37.7879] and places[1][2:4] == [-90.1994, 38.627]


def test_a_namesake_isnt_the_town():
    far, tiny = ["Clayton", "MO", -90.3, 38.6, 17000], ["Clayton", "DE", -75.6, 39.3, 900]
    alone = ["Salem", "MO", -91.5, 37.6, 9000]
    places = [far, alone, tiny]
    was = json.dumps(places)
    # One 60 miles off, one near with 20 times the people, and none for so small a place.
    assert downtowns(places, [node("Clayton", -91.5, 38.6), node("Salem", -91.6, 37.6, "180000"), node("Clayton", -75.61, 39.3)]) == 0
    assert json.dumps(places) == was


def test_one_point_is_for_one_town():
    places = [["Kansas City", "MO", -94.55, 39.12, 508000], ["Kansas City", "KS", -94.73, 39.12, 156000]]
    assert downtowns(places, [node("Kansas City", -94.58, 39.1), node("Kansas City", -94.63, 39.11)]) == 2
    assert places[0][2] == -94.58 and places[1][2] == -94.63


def test_the_published_list():
    at = {(p[0], p[1]): p[2:4] for p in reversed(load_places())}
    assert miles(at["San Francisco", "CA"], (-122.42, 37.78)) < 3
    assert miles(at["Anchorage", "AK"], (-149.89, 61.22)) < 3
    # The city pages' own points agree with search.
    off = [(c["name"], c["st"]) for c in json.loads(CITIES.read_text(encoding="utf-8"))["cities"]
           if (c["name"], c["st"]) in at and miles(at[c["name"], c["st"]], (c["lng"], c["lat"])) > 5]
    assert off == []
