import numpy as np

from pipeline import geometry as g
from pipeline.build import default_limit, overall_score


def test_straight_road_runs_at_the_limit_with_no_cornering():
    r = np.full(200, np.inf)
    v, lat = g.speed_trace(r, 10.0, np.full(200, 25.0), a_lat=4.9, a_acc=2.9, a_brake=4.9)
    assert np.allclose(v, 25.0)
    assert lat.max() == 0


def test_never_exceeds_limit_or_grip_and_brakes_before_a_hairpin():
    r = np.full(300, np.inf)
    r[150:160] = 30.0  # hairpin
    limit = np.full(300, 26.8)  # 60 mph
    v, lat = g.speed_trace(r, 10.0, limit, a_lat=4.9, a_acc=2.9, a_brake=4.9)
    assert (v <= limit + 1e-9).all()
    assert lat.max() <= 0.5 + 1e-6
    assert v[150] < v[100]          # slowed for the hairpin
    assert v[147] < v[100]          # braking starts about 58 m before it
    assert np.all(np.diff(v[100:150]) <= 1e-9)


def test_combined_score_needs_both_twisty_and_speed():
    w = dict(combine="geometric", twisty=30, speed=30, flow=15, elevation=10, surface=5, quiet=5, scenic=5)
    rest = dict(flow=80, elevation=50, surface=100, quiet=90, scenic=40)
    balanced = overall_score(dict(twisty=60, speed=60, **rest), w)
    lopsided = overall_score(dict(twisty=20, speed=100, **rest), w)
    assert balanced > lopsided


def test_unposted_numbered_routes_use_typical_posted_limit():
    sd = {"numbered": 70, "unnumbered": 60, "numbered_ref": r"^(FM|SH|US)[ -]?\d"}
    typical = {("Texas", "tertiary"): 55}
    assert default_limit({"ref": "FM 2015"}, "tertiary", sd, "Texas", typical, None) == (55, "estimated")
    assert default_limit({"ref": "FM 9"}, "secondary", sd, "Texas", {}, None) == (70, "state_default")


def test_unposted_county_roads_use_typical_local_limit():
    """13.27: a county road with no posted limit gets what county roads like it are posted at, not the legal default."""
    from pipeline.build import typical_local_limit

    sd = {"numbered": 70, "unnumbered": 60, "numbered_ref": r"^(FM|SH|US)[ -]?\d"}
    want = typical_local_limit("Texas", "county", "unclassified")
    assert want is not None and want < 60
    assert default_limit({"name": "County Road 202"}, "unclassified", sd, "Texas", {}, None) == (want, "estimated")
    assert default_limit({"name": "County Road 202"}, "unclassified", sd, "Texas", {}, None, "county") == (want, "estimated")
    # A state-kept road without a route number still falls back to the legal default.
    assert default_limit({"name": "Loop"}, "unclassified", sd, "Texas", {}, None, "state") == (60, "state_default")
    # A state with no typical limits of its own uses the national one.
    assert default_limit({}, "tertiary", None, "Nowhere", {}, None, "county")[1] == "estimated"


def test_sections_add_back_up_to_the_whole_drive():
    """Per-section sums (11.26) reproduce the whole-road drive metrics."""
    from pipeline import drive
    from pipeline.config import load_scoring

    cfg = load_scoring()
    t = np.linspace(0, 6 * np.pi, 400)
    xy = np.column_stack([t * 160, np.sin(t) * 220])  # an S-curvy road, about 3 km
    m = drive.analyze(xy, lambda d: np.full(len(d), 55 * drive.MPH), cfg["candidate"], cfg["curvature"]["bands"], cfg["drive"])
    b = m["bins"]
    assert len(b["d"]) == g.BINS
    km = sum(b["d"]) / 1000
    assert abs(sum(b["lat"]) / sum(b["t"]) - m["mean_lat_g"]) < 0.01
    assert abs(sum(b["brake"]) / km - m["braking_ms_per_km"]) < 0.5
    assert abs(sum(b["tr"]) / km - m["transitions_per_km"]) < 0.05
    assert abs(sum(b["d"]) / sum(b["t"]) - m["avg_speed_ms"]) < 0.2


def test_county_and_forest_road_numbers_are_not_state_routes():
    """Arkansas county roads ("CR 38") used to take the interstates' 75 mph as numbered routes."""
    from pipeline.build import is_numbered, typical_local_limit

    sd = {"numbered": 55, "unnumbered": 55}
    for ref in ("CR 38", "CR14", "FR 995", "FS 106", "NFD 94", "CSAH 5", "758"):
        assert not is_numbered({"ref": ref}, sd), ref
    for ref in ("US 71", "AR 7", "I 49", "LA 1", "M-22", "SR 3"):
        assert is_numbered({"ref": ref}, sd), ref
    typical = {("Arkansas", "*"): 75}
    want = typical_local_limit("Arkansas", "county", "unclassified")
    assert default_limit({"ref": "CR 38"}, "unclassified", sd, "Arkansas", typical, None) == (want, "estimated")
    # A county-kept road keeps the county limit whatever its ref says.
    assert default_limit({"ref": "AR 7"}, "unclassified", sd, "Arkansas", typical, None, "county") == (want, "estimated")
    assert default_limit({"ref": "AR 7"}, "unclassified", sd, "Arkansas", typical, None, "state") == (75, "estimated")


def test_twisty_is_the_curves_and_speed_is_how_much_the_limit_holds_you_back():
    """Plan 14.5 and 14.6 (2026-12-05): a low limit no longer lowers Twisty, and
    a twisty road whose curves already slow you keeps a good Speed."""
    import tomllib
    from pathlib import Path

    import numpy as np

    from pipeline import drive
    from pipeline.config import load_scoring

    cfg = load_scoring()
    refs = tomllib.loads((Path(__file__).parents[1] / "references.toml").read_text(encoding="utf-8"))
    assert cfg["drive"]["shape_cap_mph"] == refs["track_speed_cap_mph"]
    cand, bands, dcfg = cfg["candidate"], cfg["curvature"]["bands"], cfg["drive"]
    x = np.arange(0, 4000, 10.0)
    snake = np.column_stack([x, 40 * np.sin(x / 30)])  # esses about 22 m in radius
    straight = np.column_stack([x, np.zeros_like(x)])

    def run(xy, mph):
        legal, shape = drive.analyze_both(xy, lambda d: np.full(len(d), mph * drive.MPH), cand, bands, dcfg)
        assert "rt" in legal["bins"]
        return drive.scores(legal, shape, dcfg)

    slow, fast = run(snake, 30), run(snake, 55)
    assert abs(slow["twisty"] - fast["twisty"]) < 1e-6 and slow["twisty"] > 60
    assert slow["speed"] >= 60 and slow["speed"] > run(straight, 30)["speed"] + 40  # the curves hold you near 30 anyway
    assert run(straight, 25)["speed"] < 2 and run(straight, 55)["speed"] == 100
    assert run(straight, 35)["speed"] < 50


def test_a_park_road_is_guessed_like_park_roads(monkeypatch):
    from pipeline import build

    table = {"states": {"Illinois": {"county|*": [55, 300]}}, "national": {"county|*": [45, 9000], "park|*": [35, 2700]}}
    monkeypatch.setattr(build, "typical_local_limits", lambda: table)
    sd = {"numbered": 55, "unnumbered": 55}
    road = {"name": "Giant City Park Road"}
    assert build.default_limit(road, "unclassified", sd, "Illinois", {}, None, "park") == (35, "estimated")
    assert build.default_limit(road, "unclassified", sd, "Illinois", {}, None, "county") == (55, "estimated")
    # Never below the typical park limit (campground loops posted 25 don't set it), but a class posted higher counts.
    table["national"].update({"park|unclassified": [25, 1100], "park|secondary": [45, 1200]})
    assert build.default_limit(road, "unclassified", sd, "Illinois", {}, None, "park") == (35, "estimated")
    assert build.default_limit(road, "secondary", sd, "Illinois", {}, None, "park") == (45, "estimated")
    # A state's own park numbers are too thin to use (Tennessee's 20 came from 39 km).
    table["states"]["Illinois"]["park|*"] = [20, 39]
    assert build.default_limit(road, "unclassified", sd, "Illinois", {}, None, "park") == (35, "estimated")
    del table["states"]["Illinois"]["park|*"]
    # No park numbers anywhere: county roads, as before.
    monkeypatch.setattr(build, "typical_local_limits", lambda: {"states": table["states"], "national": {"county|*": [45, 9000]}})
    assert build.default_limit(road, "unclassified", sd, "Illinois", {}, None, "park") == (55, "estimated")
