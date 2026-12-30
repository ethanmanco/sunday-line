"""Heavy traffic and constant stops lower Overall (plan 178)."""
from pipeline import busy, inputs


def road(**kw) -> dict:
    return {"length_m": 10244, "scores": {"overall": 53}, "pavement": {"traffic_aadt": kw.get("aadt")},
            "stops": {"junctions": 36, "stops": kw.get("stops", 0), "signals": kw.get("signals", 0)}}


def test_an_ordinary_road_keeps_its_score():
    for r in (road(), road(aadt=15000), road(stops=2), road(signals=1, stops=1, aadt=9000)):
        assert not busy.mark_down(r) and r["scores"]["overall"] == 53 and "busy" not in r


def test_a_busy_road_drops_and_the_worst_drop_most():
    # RM 1431 near Austin: 22,804 vehicles a day and three lights in 6.4 miles.
    r = road(aadt=22804, signals=3)
    assert busy.mark_down(r) and r["scores"]["overall"] == 42 and 0.78 < r["busy"] < 0.8
    seen = [busy.share_left(aadt=a, signals=s, stops=0, miles=2) for a, s in ((16000, 0), (25000, 0), (60000, 0), (60000, 4), (60000, 40))]
    assert seen == sorted(seen, reverse=True) and seen[2] == busy.LEAST and seen[-1] == round(busy.LEAST ** 2, 3)


def test_the_numbers_do_not_ask_for_a_rebuild():
    assert "busy.py" in inputs.AFTER_EXPORT
    assert not any(p.name == "busy.py" for p in inputs.build_inputs())


def test_a_published_road_leaves_out_what_only_the_build_reads():
    from pipeline.tiles import trim
    r = {"speed": {"min": 45, "max": 45, "share": {"40": 0.6}}, "scores": {"overall": 60, "scenic": 50, "surface": 80, "overall_v1": 58, "scenic_v1": 40},
         "checked": None, "pavement": {"why": "county road, not measured", "traffic_aadt": 900, "iri": None, "measured": False},
         "scenery": {"forest": 0.73, "water": 0.0, "byway": None, "tags": ["forest"], "built": 0.2, "open": 1.0}, "bins": {"d": [320], "t": [13.0, 12.6]}}
    trim(r)
    assert r == {"speed": {"min": 45, "max": 45}, "scores": {"overall": 60, "scenic": 50},
                 "pavement": {"why": "county road, not measured", "traffic_aadt": 900}, "scenery": {"forest": 0.73, "open": 1}, "bins": {"d": [320], "t": [13, 12.6]}}
