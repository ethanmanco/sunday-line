import copy

from pipeline.backroads import flag
from pipeline.config import load_scoring
from pipeline.rules import BACK_ROAD, FOREST_ROAD, back_road, recategorize

CFG = load_scoring()


def props(**kw):
    p = dict(id="r1", highway="unclassified", maintained_by="county", surface_shares={"untagged": 1.0},
             pavement_measured=False, homes_per_km=3.0, name="Lost Lake Road", osm_name="Lost Lake Road", ref=None)
    p.update(kw)
    return p


def rule(**kw):
    p = props(**kw)
    return back_road(highway=p["highway"], maintained_by=p["maintained_by"],
                     untagged_share=p["surface_shares"].get("untagged", 0), pavement_measured=p["pavement_measured"],
                     homes_per_km=p["homes_per_km"], name=p["name"], ref=p["ref"], cfg=CFG)


def road(**kw):
    r = dict(id="r1", name="Lost Lake Road", category="drivers", excluded=[], checked=None,
             scores={"overall": 85}, pavement={"maintained_by": "county", "measured": False})
    r.update(kw)
    return r


def test_forest_service_and_blm_numbers():
    for text in ("FR 489.1", "FS 56", "BLM 2508", "Forest Route 25N23", "NF-123", "FR489", "USFS 210",
                 "Forest Service Road 77", "Forest Road 150"):
        assert FOREST_ROAD.search(text), text
    for text in ("Forest Road", "Forest Hills Drive", "FM 4", "Frontier Road", "Fresno Road"):
        assert not FOREST_ROAD.search(text), text


def test_back_roads_need_a_check():
    assert rule(ref="FR 489.1", homes_per_km=12)  # a forest road, even with cabins along it
    assert rule(homes_per_km=0.2)  # nothing along it
    assert rule(maintained_by=None, homes_per_km=4)  # not in federal road data, few buildings
    assert not rule(maintained_by=None, homes_per_km=6)
    assert not rule(homes_per_km=3)  # a county road with some houses


def test_what_keeps_a_road_on_the_list():
    assert not rule(homes_per_km=0, surface_shares={"untagged": 0.2, "paved": 0.8})  # mapped paved
    assert not rule(homes_per_km=0, pavement_measured=True)  # measured, or a member checked it
    assert not rule(homes_per_km=0, maintained_by="state")  # the state keeps it up
    assert not rule(homes_per_km=0, highway="tertiary")  # a bigger road
    assert not rule(homes_per_km=None)  # no building data: only a road number can say
    assert rule(homes_per_km=None, ref="FS 56")


def test_flag_moves_back_roads_to_needs_a_check_and_can_run_again():
    data = {"roads": [road(), road(id="r2"), road(id="r3", checked="good"),
                      road(id="r4", category="unsure", excluded=["looks like gravel in aerial photos (needs a check)"]),
                      road(id="r5", category="other", excluded=["speed limit under 30 mph"])]}
    p = {i: props(id=i, homes_per_km=0) for i in ("r1", "r3", "r4", "r5")}
    p["r2"] = props(id="r2", homes_per_km=8)
    assert flag(data, p, CFG) == 2
    by = {r["id"]: r for r in data["roads"]}
    assert by["r1"]["category"] == "unsure" and by["r1"]["excluded"] == [BACK_ROAD]
    assert by["r2"]["category"] == "drivers"
    assert by["r3"]["category"] == "drivers"  # a person's check stands
    assert by["r4"]["excluded"] == ["looks like gravel in aerial photos (needs a check)"]  # one surface reason is enough
    assert by["r5"]["category"] == "other" and by["r5"]["excluded"][-1] == BACK_ROAD
    before = copy.deepcopy(data)
    assert flag(data, p, CFG) == 0 and data == before


def test_the_merge_keeps_the_reason():
    r = road(category="unsure", excluded=[BACK_ROAD])
    recategorize(r, CFG)
    assert r["category"] == "unsure" and r["excluded"] == [BACK_ROAD]
