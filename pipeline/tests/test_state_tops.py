"""The state pages' road lists (states.json)."""
from __future__ import annotations

import json

from pipeline import polyline
from pipeline.tiles import state_tops, write_map_squares


def road(rid: str, state: str | None, overall: int, twisty: int = 50, category: str = "drivers") -> dict:
    return {
        "id": rid, "name": f"Road {rid}", "ref": None, "near": "Town", "state": state, "status": "candidate",
        "category": category, "excluded": [], "length_m": 5000, "scores": {"overall": overall, "twisty": twisty},
        "speed": {"min": 45, "max": 45, "units": "mph", "source": "posted", "text": "45 mph posted", "note": None},
        "start": [-86.5, 35.5], "end": [-86.4, 35.6], "bbox": [-86.5, 35.5, -86.4, 35.6],
        "line": polyline.encode([(-86.5, 35.5), (-86.4, 35.6)]), "osm_way_ids": [1, 2],
    }


def test_best_first_per_state_and_only_drivers_roads():
    out = state_tops([
        road("a", "Tennessee", 70), road("b", "Tennessee", 90), road("c", "Tennessee", 99, category="gravel"),
        road("d", "Kentucky", 60), road("e", None, 95),
    ])
    assert list(out) == ["Kentucky", "Tennessee"]
    assert out["Tennessee"]["drivers"] == 2
    assert [r["id"] for r in out["Tennessee"]["roads"]] == ["b", "a"]


def test_keeps_only_the_top_and_breaks_ties_the_same_way():
    roads = [road(f"r{i}", "Ohio", 80, twisty=i % 3) for i in range(30)]
    out = state_tops(roads, keep=25)["Ohio"]
    assert out["drivers"] == 30 and len(out["roads"]) == 25
    assert out["roads"] == state_tops(list(reversed(roads)), keep=25)["Ohio"]["roads"]
    assert out["roads"][0]["scores"]["twisty"] == 2


def test_short_roads_count_but_are_not_among_the_top():
    out = state_tops([road("a", "Ohio", 60), {**road("b", "Ohio", 95), "length_m": 1700}])["Ohio"]
    assert out["drivers"] == 2 and [r["id"] for r in out["roads"]] == ["a"]


def test_roads_are_light():
    r = state_tops([road("a", "Ohio", 80)])["Ohio"]["roads"][0]
    assert r["light"] is True and r["cell"] == "35_-87"
    assert "osm_way_ids" not in r and "text" not in r["speed"]


def test_a_run_whose_outline_placed_no_road_takes_its_state():
    # Plan 57: New York's outline was broken, so every New York road had no
    # state and New York had no state page.
    roads = [road("a", None, 90), road("b", None, 80), road("c", "Vermont", 70), road("d", None, 99)]
    out = state_tops(roads, region_of={"a": "ny", "b": "ny", "c": "vt", "d": "vt"})
    assert sorted(out) == ["New York", "Vermont"]
    assert out["New York"]["drivers"] == 2
    assert [r["id"] for r in out["New York"]["roads"]] == ["a", "b"]
    assert out["New York"]["roads"][0]["state"] == "New York"
    # Vermont's outline worked, so its road with no state is over the border.
    assert out["Vermont"]["drivers"] == 1


def test_without_runs_roads_with_no_state_stay_out():
    assert state_tops([road("a", None, 90)]) == {}
    assert state_tops([road("a", None, 90)], region_of={"a": "shreveport"}) == {}


def test_runs_read_back_from_the_search_files(tmp_path):

    from pipeline.tiles import runs_from_names

    (tmp_path / "names-NY.json").write_text(json.dumps({"roads": [["a", "Road a", "", 0, 0, 90, "42_-75"]]}))
    (tmp_path / "names-VT.json").write_text(json.dumps({"roads": [["c", "Road c", "", 0, 0, 70, "44_-73"]]}))
    (tmp_path / "42_-75.json").write_text(json.dumps({"roads": []}))
    assert runs_from_names(tmp_path) == {"a": "ny", "c": "vt"}


def test_map_squares_split_the_left_out_roads_and_keep_the_whole_line(tmp_path):
    line = polyline.encode([(-86.5 + i / 1000, 35.5 + (i % 2) / 1000) for i in range(40)])
    rows = [{**road("a", "Ohio", 80), "line": line}, road("b", "Ohio", 60, category="gravel"), road("c", "Ohio", 40, category="other")]
    rows[0]["scores"]["overall_v1"] = 77
    write_map_squares("35_-87", rows, tmp_path)
    main, other = (json.loads((tmp_path / f"{n}.json").read_text())["roads"] for n in ("35_-87", "35_-87-other"))
    assert [r["id"] for r in main] == ["a", "b"] and [r["id"] for r in other] == ["c"]
    assert main[0]["line"] == line and "osm_way_ids" not in main[0] and "text" not in main[0]["speed"]
    assert main[0]["scores"] == {"overall": 80, "twisty": 50}
    write_map_squares("1_1", rows[:1], tmp_path)
    assert json.loads((tmp_path / "1_1-other.json").read_text()) == {"roads": []}
