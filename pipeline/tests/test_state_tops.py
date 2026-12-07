"""The state pages' road lists (states.json)."""
from __future__ import annotations

from pipeline import polyline
from pipeline.tiles import state_tops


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


def test_roads_are_light():
    r = state_tops([road("a", "Ohio", 80)])["Ohio"]["roads"][0]
    assert r["light"] is True and r["cell"] == "35_-87"
    assert "osm_way_ids" not in r and "text" not in r["speed"]
