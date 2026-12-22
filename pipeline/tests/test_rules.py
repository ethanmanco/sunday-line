from pipeline.borders import border_copies
from pipeline.config import load_scoring
from pipeline.rules import is_short, keep_reasons, park_service_cap, recategorize, speed_reason, too_short

CFG = load_scoring()
VENUE = "next to an off-road or motor venue (Sur Sur Mountain Rides)"
SLOW = "speed limit under 35 mph"
CHECK = "county road: pavement not confirmed (needs a check)"


def park(name):
    return f"inside {name} (may charge entry)"


def test_a_public_road_past_a_venue_stays_on_the_list():
    # Sevierville Pike, a county road by Knoxville, was hidden by a place called Devils Race Track (plan 76).
    for keeper in ("state", "county", "town", "city"):
        assert keep_reasons([VENUE], keeper, CFG) == []
    assert keep_reasons([VENUE], None, CFG) == [VENUE]
    inside = "inside an off-road or motor park (Hidden Falls Adventure Park)"
    assert keep_reasons([inside], "state", CFG) == [inside]


def test_a_short_road_is_kept_only_on_the_drivers_list():
    assert is_short({"length_m": 1700}) and not is_short({"length_m": 3000})
    assert not too_short({"length_m": 1700, "category": "drivers"})
    for category in ("unsure", "gravel", "other"):
        assert too_short({"length_m": 1700, "category": category})
        assert not too_short({"length_m": 3000, "category": category})


def test_free_parks_and_forests_do_not_hide_roads():
    for name in ("Adirondack Park", "Catskill Park", "North Cascades National Park Complex",
                 "Chequamegon-Nicolet National Forest - Medford-Park Falls District"):
        assert keep_reasons([park(name)], None, CFG) == []
    for name in ("Glacier National Park", "Zion National Park", "State Forest State Park"):
        assert keep_reasons([park(name)], "state", CFG) == [park(name)]


def road(excluded, category="other", by="state"):
    return {"excluded": excluded, "category": category, "pavement": {"maintained_by": by}}


def test_an_exported_road_moves_to_the_right_list():
    r = road([park("Adirondack Park")])
    assert recategorize(r, CFG) and (r["category"], r["excluded"]) == ("drivers", [])
    r = road([park("Adirondack Park"), CHECK], by="county")
    assert recategorize(r, CFG) and (r["category"], r["excluded"]) == ("unsure", [CHECK])
    r = road([VENUE, SLOW])
    assert recategorize(r, CFG) and (r["category"], r["excluded"]) == ("other", [SLOW])
    r = road([VENUE, "tagged unpaved in OpenStreetMap"], "gravel")
    assert recategorize(r, CFG) and r["category"] == "gravel"
    r = road([SLOW])
    assert not recategorize(r, CFG) and r["category"] == "other"


def share(s25=1.0, s30=1.0, s35=1.0, s40=1.0):
    return {25: s25, 30: s30, 35: s35, 40: s40}


def test_slow_roads_need_a_better_score():
    assert speed_reason(share(), 30, CFG) is None
    # Tail of the Dragon: all 30 mph, Overall 54.
    assert speed_reason(share(s35=0, s40=0), 54, CFG) is None
    assert speed_reason(share(s35=0, s40=0), 45, CFG) is None
    assert speed_reason(share(s35=0, s40=0), 44, CFG) == "speed limit under 35 mph and overall score under 45"
    # A good road needs 60% at 30 or more (plan 73); the rest still need 80%.
    assert speed_reason(share(s30=0.6, s35=0, s40=0), 45, CFG) is None
    assert speed_reason(share(s30=0.59, s35=0, s40=0), 70, CFG) == "speed limit under 30 mph"
    assert speed_reason(share(s30=0.79, s35=0.79), 44, CFG) == "speed limit under 30 mph"
    # Mostly 35 or more: the old rule, no extra bar.
    assert speed_reason(share(s30=0.9, s35=0.8), 31, CFG) is None


def test_the_merge_applies_the_current_minimum():
    def r(overall, excluded, **sh):
        s = {str(k): v for k, v in share(**sh).items()}
        return {**road(excluded), "scores": {"overall": overall}, "speed": {"share": s, "units": "mph"}}

    dragon = r(54, [SLOW], s35=0, s40=0)
    assert recategorize(dragon, CFG) and (dragon["category"], dragon["excluded"]) == ("drivers", [])
    street = r(33, [SLOW], s35=0, s40=0)
    assert recategorize(street, CFG) and street["category"] == "other"
    assert not recategorize(street, CFG)
    old = road([SLOW])  # exported before the shares were kept: left alone
    assert not recategorize(old, CFG)
    checked = {**r(54, [SLOW], s35=0, s40=0), "checked": "slow"}
    assert not recategorize(checked, CFG)


def test_park_service_limits():
    # North Carolina reports 55 to FHWA for the parkway; the Park Service says 45.
    assert park_service_cap("Blue Ridge Parkway", 66, True, CFG) == 45
    assert park_service_cap("Blue Ridge Parkway", None, True, CFG) == 45
    assert park_service_cap("Natchez Trace Parkway", None, False, CFG) == 50
    # Other Park Service roads: federal default, only when nothing is posted.
    assert park_service_cap("Foothills Parkway", 66, False, CFG) == 45
    assert park_service_cap("North Park Road", 66, True, CFG) is None
    assert park_service_cap("Foothills Parkway", None, False, CFG) == 45
    assert park_service_cap("Foothills Parkway", None, True, CFG) is None
    assert park_service_cap("Some County Road", 2, False, CFG) is None
    assert park_service_cap(None, None, False, CFG) is None


def copies(*specs):
    """specs: (id, region, state, maintained_by, start_x, end_x, overall); every line runs east on one street."""
    roads, region = {}, {}
    for rid, reg, state, by, x0, x1, overall in specs:
        roads[rid] = {"id": rid, "state": state, "length_m": round((x1 - x0) * 1000), "osm_way_ids": [1, 2],
                      "pavement": {"maintained_by": by}, "scores": {"overall": overall},
                      "line": [(-84 + x0 / 90, 35.0), (-84 + x1 / 90, 35.0)]}
        region[rid] = reg
    return border_copies(roads, region, lambda line: line)


def test_the_cut_off_copy_of_a_border_road_is_dropped():
    assert copies(("nc", "nc", "North Carolina", "state", 0, 28, 62), ("tn", "tn", None, "state", 0, 18, 64)) == {"tn": "nc"}


def test_the_copy_that_knows_more_is_kept():
    # Nearly the same length: the one with a road record wins, even scoring lower.
    assert copies(("pa", "pa", "Pennsylvania", None, 0, 6, 58), ("ny", "ny", None, "state", 0.2, 6, 55)) == {"pa": "ny"}
    # A much longer copy that knows less: keep both.
    assert copies(("nv", "nv", "Nevada", None, 0, 8, 46), ("ca", "ca", "California", "state", 0, 5, 49)) == {}


def test_roads_that_only_meet_at_the_border_are_both_kept():
    assert copies(("a", "nc", "North Carolina", "state", 0, 10, 60), ("b", "tn", "Tennessee", "state", 9.5, 20, 60)) == {}
    # Two pieces from the same state are never copies.
    assert copies(("a", "nc", None, None, 0, 10, 60), ("b", "nc", None, None, 0, 10, 50)) == {}


def test_dropped_roads_point_at_one_that_stays():
    out = copies(("a", "nc", None, "state", 0, 20, 60), ("b", "tn", None, "state", 0, 15, 60), ("c", "ga", None, "state", 0, 10, 60))
    assert set(out) == {"b", "c"} and set(out.values()) == {"a"}


def test_unknown_pavement_stops_counting_against_a_road():
    from pipeline.build import overall_score
    from pipeline.config import load_scoring
    from pipeline.rules import unknown_pavement

    cfg = load_scoring()
    ow = cfg["overall"]
    parts = dict(twisty=50, speed=50, scenic=50, flow=50, elevation=50, quiet=50, surface=50, pavement=34)
    counted = overall_score(parts, ow)
    left_out = overall_score({**parts, "pavement_known": 0}, ow)
    assert round(left_out, 6) == 50 and counted < 50

    def road(**kw):
        return {"category": "unsure", "checked": None, "scores": {"overall": round(counted), "pavement": 34},
                "excluded": ["city street, not measured: pavement not confirmed (needs a check)"],
                "pavement": {"measured": False}, **kw}

    r = road()
    assert unknown_pavement(r, cfg) and r["category"] == "drivers" and r["excluded"] == []
    assert r["scores"]["pavement_known"] == 0 and abs(r["scores"]["overall"] - 50) <= 1
    assert not unknown_pavement(r, cfg)  # once only
    # Gravel-looking roads still wait; measured roads keep their score and reasons.
    g = road(excluded=["looks like gravel in aerial photos (needs a check)", "county road, not measured: pavement not confirmed (needs a check)"])
    unknown_pavement(g, cfg)
    assert g["category"] == "unsure" and g["excluded"] == ["looks like gravel in aerial photos (needs a check)"]
    m = road(pavement={"measured": True}, excluded=["state highway, measured rough: rough pavement"], category="other")
    unknown_pavement(m, cfg)
    assert m["scores"]["pavement_known"] == 1 and m["scores"]["overall"] == round(counted) and m["category"] == "other"


def test_unmeasured_pavement_lowers_high_scores_only():
    """Plan 75: it counts as 55 where that lowers Overall, and never raises a score."""
    from pipeline.build import overall_score
    from pipeline.config import load_scoring
    from pipeline.rules import count_unmeasured, unknown_pavement, unmeasured_pavement

    cfg = load_scoring()
    ow = cfg["overall"]
    at = ow["unmeasured_pavement"][0]
    even = lambda n: dict(twisty=n, speed=n, scenic=n, flow=n, elevation=n, quiet=n, surface=n, pavement=77, pavement_known=0)  # noqa: E731
    assert round(overall_score(even(92), ow), 2) == round(92 * 0.84 + 0.16 * at, 2)  # Mount Sterling Road: 92 to 86
    assert round(overall_score(even(45), ow), 6) == 45
    scores = [count_unmeasured(x, ow) for x in range(101)]
    assert all(b > a for a, b in zip(scores, scores[1:]))  # the order never flips
    assert overall_score({**even(92), "pavement_known": 1, "pavement": 85}, ow) > overall_score(even(92), ow)

    def road(overall, **s):
        return {"category": "drivers", "checked": None, "excluded": [], "pavement": {"measured": False}, "scores": {"overall": overall, "pavement": 77, **s}}

    for version, want in (("5.0", 86), (None, 86), ("5.1", 92), ("6.0", 92)):  # a 5.1 build already counted it
        r = road(92, pavement_known=0)
        unknown_pavement(r, cfg)
        unmeasured_pavement(r, version, cfg)
        assert r["scores"]["overall"] == want, version
    m = road(92, pavement_known=1)
    unmeasured_pavement(m, "5.0", cfg)
    assert m["scores"]["overall"] == 92
