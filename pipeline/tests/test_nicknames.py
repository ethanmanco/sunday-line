"""Road nicknames in the search index (plan 113)."""
from __future__ import annotations

import json

from pipeline import nicknames as nk

# [id, name, near, lng, lat, overall, square]
NAMES = {
    "TN": [
        ["far", "Calderwood Highway (US 129)", "Maryville", -83.995, 35.749, 41, "c1"],
        ["dragon", "Calderwood Highway (US 129)", "Calderwood", -83.99, 35.54, 82, "c2"],
        ["other", "Parson Branch Road (US 1290)", "Calderwood", -83.996, 35.542, 60, "c2"],
        ["sky", "Cherohala Skyway (TN 165)", "Tellico", -84.1, 35.3, 90, "c2"],
    ],
    "TX": [["a", "Ranch Road 335 (RM 335)", "Leakey", -100.0, 29.9, 80, "c3"], ["b", "Ranch Road 337 (RM 337)", "Medina", -99.6, 29.8, 85, "c3"]],
}
DRAGON = {"names": ["Tail of the Dragon", "Deals Gap"], "parts": [{"st": "TN", "ref": "US 129", "at": [-83.996, 35.542]}]}
SISTERS = {"names": ["Twisted Sisters"], "parts": [{"st": "TX", "ref": "RM 335", "at": [-100.0, 29.9]}, {"st": "TX", "ref": "RM 337", "at": [-99.6, 29.8]}]}


def test_placed_by_whole_route_number_and_nearest_start():
    index, app, notes = nk.build([DRAGON], NAMES, {})
    assert index["nicknames"][0]["roads"] == [["dragon", "Calderwood Highway (US 129)", "Calderwood", "TN", -83.99, 35.54, 82, "c2"]]
    assert app == {"title": {"dragon": "Tail of the Dragon"}, "part": {}} and notes == []


def test_a_name_for_several_roads_doesnt_head_their_pages():
    _, app, _ = nk.build([SISTERS], NAMES, {})
    assert app == {"title": {}, "part": {"a": "Twisted Sisters", "b": "Twisted Sisters"}}
    assert nk.build([{**DRAGON, "names": ["Foothills Scenic Byway"]}], NAMES, {})[1] == {"title": {}, "part": {}}
    assert nk.build([{**DRAGON, "search_only": True}], NAMES, {})[1] == {"title": {}, "part": {}}
    # One road that changes its number at the state line is still one road.
    assert nk.whole_title([{"st": "NC", "ref": "NC 143"}, {"st": "TN", "ref": "TN 165"}])


def test_says_what_moved_or_is_gone():
    moved = {"names": ["Old Dragon"], "parts": [{"st": "TN", "ref": "US 129", "at": [-83.99, 35.58]}]}
    gone = {"names": ["Lost Road"], "parts": [{"st": "TN", "ref": "US 129", "at": [-80.0, 36.0]}]}
    index, _, notes = nk.build([moved, gone], NAMES, {})
    assert [n["names"][0] for n in index["nicknames"]] == ["Old Dragon"]
    assert len(notes) == 2 and "2.8 mi" in notes[0] and "Lost Road: no US 129" in notes[1]


def test_byways_come_from_the_map_data():
    ways = {"dragon": "Foothills Byway (TN)", "far": "Foothills Byway: North Loop", "sky": "Cherohala Skyway", "a": "Scenic Route 84", "b": "Deals Gap"}
    index, _, _ = nk.build([DRAGON], NAMES, ways)
    # Merged under one name, best road first; none for a name the road, a nickname or a sign already has.
    assert [(w["names"], [r[0] for r in w["roads"]]) for w in index["byways"]] == [(["Foothills Byway"], ["dragon", "far"])]


def test_the_list_itself_is_sound():
    rows = json.loads(nk.SOURCE.read_text(encoding="utf-8"))
    assert len(rows) > 10
    for n in rows:
        assert n["names"] and n["parts"] and n["source"].startswith("http"), n
        for p in n["parts"]:
            assert len(p["st"]) == 2 and p["ref"] and -180 < p["at"][0] < -60 and 17 < p["at"][1] < 72, n
        assert "\u2014" not in json.dumps(n, ensure_ascii=False)
    pairs = [(x, st) for n in rows for x in {y.lower() for y in n["names"]} for st in {p["st"] for p in n["parts"]}]
    assert len(pairs) == len(set(pairs)), {p for p in pairs if pairs.count(p) > 1}
