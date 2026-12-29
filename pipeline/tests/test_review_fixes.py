"""Fixes from the scoring pipeline review of 2026-12-13, one block per finding."""
from __future__ import annotations

import dataclasses
import gzip
import hashlib
import http.server
import importlib.util
import json
import math
import sys
import threading
import time
from pathlib import Path

import numpy as np
import pytest
import shapely

from pipeline import build, check, drive, fetch, hpms, inputs, land_roads, members, moves, nicknames, photos, polyline, rules, signs, states, tiles
from pipeline import score_line as sl
from pipeline.config import load_region, load_scoring
from pipeline.score_parts import mostly_state_kept, pick_sections

CFG = load_scoring()
REPO = Path(__file__).resolve().parents[2]


def script(name: str):
    sys.path.insert(0, str(REPO / "scripts"))
    spec = importlib.util.spec_from_file_location(name, REPO / "scripts" / f"{name}.py")
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


# ---- 1: which federal record a road takes, and roads with no owner ----

ROAD = shapely.LineString([(0, 0), (1000, 0)])
ON_IT = shapely.points([[x, 1.0] for x in range(50, 1000, 100)])


def test_a_blank_twin_record_never_hides_the_owner():
    """Missouri reports a road twice on one line, once with only a route number."""
    blank = {"ownership": None, "routesigning": 4}
    full = {"ownership": 1, "iri": 90}
    for order in ([blank, full], [full, blank]):
        assert pick_sections([ROAD, ROAD], order, ON_IT, 12) == [full] * len(ON_IT)
    # A few centimeters of rounding between the twins doesn't change that...
    nearer = shapely.LineString([(0, 0.08), (1000, 0.08)])
    assert pick_sections([nearer, ROAD], [blank, full], ON_IT, 12) == [full] * len(ON_IT)
    # ...but another road's owner isn't borrowed.
    beside = shapely.LineString([(0, 9), (1000, 9)])
    assert pick_sections([ROAD, beside], [blank, {"ownership": 2}], ON_IT, 12) == [blank] * len(ON_IT)


def test_the_nearest_record_wins_and_far_ones_dont_count():
    near, far = {"ownership": 2}, {"ownership": 1}
    beside = shapely.LineString([(0, 6), (1000, 6)])
    assert pick_sections([beside, ROAD], [far, near], ON_IT, 12) == [near] * len(ON_IT)
    assert pick_sections([shapely.LineString([(0, 30), (1000, 30)])], [far], ON_IT, 12) == [None] * len(ON_IT)
    assert pick_sections([], [], ON_IT, 12) == [None] * len(ON_IT)


def guess(st: str, tags: dict, highway: str, **kw):
    region = load_region(st)
    state = region.states[0]
    base = dict(ownership=None, route_ref=build.state_route_ref(region.state_codes), kept_by_state=False, in_town=False,
                in_park=False, sd=region.speed_defaults.get(state), state=state, typical={}, region=region)
    return build.guess_limit(tags, highway, **{**base, **kw})


def test_a_numbered_route_with_no_owner_is_the_states():
    """US 321 in Tennessee found no federal record within 12 m (a divided highway) and was guessed at 35."""
    assert guess("tn", {"ref": "US 321;TN 73"}, "primary") == (55, "estimated", "state")
    assert guess("tn", {"ref": "US 321"}, "primary") == guess("tn", {"ref": "US 321"}, "primary", ownership=1)
    # A county that owns a numbered road keeps it, and so do county road numbers.
    county = guess("tn", {"ref": "US 321"}, "primary", ownership=2)
    assert county[2] == "local" and county == guess("tn", {"name": "Back Road"}, "primary")
    assert guess("tn", {"ref": "CR 12"}, "tertiary")[2] == "local"


def test_a_gap_in_the_states_records_stays_the_states():
    """Missouri's lettered routes ("AA") carry no number that says who keeps them."""
    state, county = {"ownership": 1}, {"ownership": 2}
    assert mostly_state_kept([state, state, None, county], [1, 1, 1, 1])
    assert not mostly_state_kept([state, None, None, county], [1, 1, 1, 1])
    assert guess("mo", {"ref": "AA"}, "secondary", kept_by_state=True) == guess("mo", {"ref": "AA"}, "secondary", ownership=1)
    assert guess("mo", {"ref": "AA"}, "secondary", kept_by_state=True)[2] == "state"


def test_federal_park_land_isnt_guessed_as_the_states():
    # An owner federal data names but we don't group (66, the Park Service) is still an owner.
    assert guess("tn", {"ref": "US 441"}, "primary", ownership=66, in_park=True)[2] == "local"


# ---- 2: modeled speeds ----

def test_scaling_the_sections_would_not_hide_the_speeds():
    """Why the published sections aren't just scaled: one public number undoes it.
    A stretch the curves never slow runs at the known 55 mph cap, and a stretch at
    a posted limit runs at that limit; either gives the scale, then every speed."""
    x = np.arange(0, 6000, 10.0)
    xy = np.column_stack([x, np.where(x < 3000, 0, 40 * np.sin((x - 3000) / 30))])  # straight, then esses
    legal, _ = drive.analyze_both(xy, lambda d: np.full(len(d), 45 * drive.MPH), CFG["candidate"], CFG["curvature"]["bands"], CFG["drive"])
    b = legal["bins"]
    true = np.array(b["d"]) / np.array(b["rt"]) / drive.MPH
    secret = 1 / sum(b["rt"])
    t, rt = np.array(b["t"]) * secret, np.array(b["rt"]) * secret
    from_cap = (np.array(b["d"]) / rt).max() / (CFG["drive"]["shape_cap_mph"] * drive.MPH)
    from_sign = (np.array(b["d"]) / t).max() / (45 * drive.MPH)
    for scale in (from_cap, from_sign):
        assert np.abs(np.array(b["d"]) / (rt * scale) / drive.MPH - true).max() < 1.5


# ---- 4, 5, 10: the on-request scorer, start to finish with made-up services ----

LAT, LON = 35.6, -84.2


def line_points():
    lon = np.linspace(LON, LON + 0.05, 120)
    return np.column_stack([lon, LAT + 0.0015 * np.sin((lon - LON) * 900)])


def overpass_answer(**kw):
    pts = [{"lon": x, "lat": y} for x, y in line_points()]
    tags = {"highway": "secondary", "name": "Test Road", **kw}
    return {"elements": [
        {"type": "way", "id": 1, "tags": tags, "geometry": pts},
        {"type": "area", "id": 2, "tags": {"boundary": "administrative", "admin_level": "4", "name": "Tennessee"}},
    ]}


def federal(props):
    coords = [[round(x, 6), round(y, 6)] for x, y in line_points()]
    return {"type": "FeatureCollection", "features": [{"geometry": {"type": "LineString", "coordinates": coords}, "properties": props}]}


@pytest.fixture
def services(monkeypatch):
    """What each public service answers; a test changes one."""
    say = {"overpass": overpass_answer(), "hpms": federal({"ownership": 1, "f_system": 5}), "usgs": None}

    def get(url, data=None, timeout=120):
        if url == sl.OVERPASS:
            return json.dumps(say["overpass"]).encode()
        if "HPMS" in url:
            return json.dumps(say["hpms"](url) if callable(say["hpms"]) else say["hpms"]).encode()
        if url == sl.USGS_SAMPLES:
            import urllib.parse
            pts = json.loads(urllib.parse.parse_qs(data.decode())["geometry"][0])["points"]
            if say["usgs"]:
                return json.dumps(say["usgs"](pts)).encode()
            return json.dumps({"samples": [{"locationId": i, "value": str(300 + 40 * math.sin(p[0] * 2000))} for i, p in enumerate(pts)]}).encode()
        raise AssertionError(url)

    monkeypatch.setattr(sl, "_get", get)
    monkeypatch.setattr(hpms, "fields_for", lambda st: tuple(hpms.FIELDS))
    return say


def score():
    return sl.score_line(polyline.encode([tuple(p) for p in line_points()]))


def test_unmeasured_pavement_is_left_out_and_said(services):
    r = score()
    s = r["scores"]
    assert s["pavement_known"] == 0
    parts = {k: s[k] for k in ("twisty", "speed", "pavement", "flow", "elevation", "scenic", "quiet", "surface")}
    assert abs(s["overall"] - build.overall_score({**parts, "pavement_known": 0}, CFG["overall"])) <= 1.5
    services["hpms"] = federal({"ownership": 1, "f_system": 5, "iri": 80})
    assert score()["scores"]["pavement_known"] == 1


def test_what_a_scored_road_shows_too(services):
    """The nearest town, traffic and the road's OpenStreetMap way (plan 134)."""
    d = score()["details"]
    assert (d["near"], d["traffic"], d["way"]) == (None, None, 1)
    x, y = LON + 0.025, LAT
    services["hpms"] = federal({"ownership": 1, "f_system": 5, "aadt": 1234})
    services["overpass"]["elements"] += [
        {"type": "node", "id": 5, "lon": x + 0.01, "lat": y, "tags": {"place": "hamlet", "name": "Close By"}},
        {"type": "node", "id": 6, "lon": x + 0.05, "lat": y, "tags": {"place": "town", "name": "The Town"}},
        {"type": "node", "id": 7, "lon": x + 0.09, "lat": y, "tags": {"place": "city", "name": "Far City"}},
    ]
    d = score()["details"]
    # A town in reach is named before a closer hamlet, as in the build.
    assert (d["near"], d["traffic"]) == ("The Town", 1234)
    del services["overpass"]["elements"][-2:]
    assert score()["details"]["near"] == "Close By"


def test_no_modeled_speeds_come_back(services):
    r = score()
    assert "bins" not in r["details"]
    assert not {"t", "rt", "avg_speed_ms", "legal_avg_speed"} & set(r["details"])


def test_a_partial_map_answer_waits_for_a_retry(services):
    services["overpass"] = {**overpass_answer(), "remark": "runtime error: Query timed out in \"query\" at line 3 after 90 seconds."}
    with pytest.raises(sl.ServiceDown, match="partial"):
        score()


def test_an_error_inside_a_good_reply_waits_for_a_retry(services):
    services["hpms"] = {"error": {"code": 500, "message": "Error performing query operation"}}
    with pytest.raises(sl.ServiceDown):
        score()


def test_federal_sections_come_page_by_page(monkeypatch):
    total, asked = 4500, []

    def get(url, data=None, timeout=120):
        import urllib.parse
        q = urllib.parse.parse_qs(urllib.parse.urlsplit(url).query)
        at, n = int(q["resultOffset"][0]), int(q["resultRecordCount"][0])
        asked.append(at)
        return json.dumps({"features": [{"geometry": {"type": "LineString"}, "properties": {"i": i}} for i in range(at, min(total, at + n))]}).encode()

    monkeypatch.setattr(sl, "_get", get)
    monkeypatch.setattr(hpms, "fields_for", lambda st: ("ownership",))
    got = sl.hpms_sections("TN", (-84, 35, -83, 36))
    assert asked == [0, 2000, 4000] and [f["properties"]["i"] for f in got] == list(range(total))


def test_a_missing_elevation_batch_isnt_drawn_as_a_flat_road(monkeypatch):
    pts = np.column_stack([np.linspace(-84, -83.9, 800), np.full(800, 35.0)])
    calls = []

    def get(url, data=None, timeout=120):
        calls.append(1)
        if len(calls) == 2:
            return json.dumps({"error": {"code": 500}}).encode()
        return json.dumps({"samples": [{"locationId": i, "value": "100"} for i in range(400)]}).encode()

    monkeypatch.setattr(sl, "_get", get)
    assert sl.usgs_elevations(pts) is None  # so `elevations` asks the other service for the whole road
    monkeypatch.setattr(sl, "_get", lambda *a, **k: json.dumps({"samples": [{"locationId": i, "value": "100"} for i in range(200)]}).encode())
    assert sl.usgs_elevations(pts) is None
    monkeypatch.setattr(sl, "_get", lambda *a, **k: json.dumps({"samples": [{"locationId": i, "value": "100"} for i in range(400)]}).encode())
    assert len(sl.usgs_elevations(pts)) == 800


def test_the_scorer_guesses_like_the_build(services):
    services["hpms"] = {"features": []}
    # A rural road mapped as residential: the rural guess, not the city's 25.
    services["overpass"] = overpass_answer(highway="residential")
    rural = score()["details"]["speed_limit"]
    assert rural == f"{int(guess('tn', {}, 'residential')[0])} mph" and rural != "25 mph"
    # Inside a mapped neighborhood it's a city street.
    box = [{"lon": LON + dx, "lat": LAT + dy} for dx, dy in ((-.01, -.01), (.06, -.01), (.06, .01), (-.01, .01), (-.01, -.01))]
    services["overpass"]["elements"].append({"type": "way", "id": 3, "tags": {"landuse": "residential"}, "geometry": box})
    assert score()["details"]["speed_limit"] == "25 mph"
    # Inside a park: what park roads are posted at.
    services["overpass"] = overpass_answer(highway="unclassified")
    services["overpass"]["elements"].append({"type": "area", "id": 4, "tags": {"boundary": "protected_area", "name": "Some Forest"}})
    r = score()["details"]
    assert r["speed_limit"] == f"{int(build.typical_local_limit('Tennessee', 'park', 'unclassified'))} mph" and r["state"] == "Tennessee"


def test_the_scorer_knows_what_numbered_routes_are_posted_at(tmp_path):
    table = build.typical_numbered_table()
    assert table[("Texas", "tertiary")] == 55
    fm = dict(tags={"ref": "FM 2015"}, highway="tertiary", ownership=1)
    assert guess("tx", typical=table, **fm)[0] == 55
    assert guess("tx", typical={}, **fm)[0] == load_region("tx").speed_defaults["Texas"]["numbered"]  # the fallback
    assert build.typical_numbered_table(tmp_path / "none.json") == {}


def test_the_numbered_table_is_gathered_from_the_builds(tmp_path):
    table = tmp_path / "t.json"
    table.write_text(json.dumps({"states": {"Texas": {"*": 70}, "Arkansas": {"*": 55}}}), encoding="utf-8")
    for st, said in (("tx", {"Texas": {"*": 65}, "Arkansas": {"*": 10}}), ("ri", {})):
        (tmp_path / st).mkdir()
        (tmp_path / st / "typical_numbered.json").write_text(json.dumps(said), encoding="utf-8")
    assert script("typical_numbered").gather(tmp_path, table)["states"] == {"Texas": {"*": 65}, "Arkansas": {"*": 55}}


# ---- 3: verdicts follow a road to its new ID only when it's mostly the same road ----

def straight(lon0, lon1, n=20, lat=31.0):
    return polyline.encode([(float(x), lat) for x in np.linspace(lon0, lon1, n)])


def test_covers_is_the_share_of_each_road():
    old = straight(-95.0, -94.96)
    assert moves.covers(old, straight(-95.0, -94.96, 7)) == pytest.approx((1, 1), abs=0.01)
    assert moves.covers(old, straight(-95.0, -94.92)) == pytest.approx((0.5, 1), abs=0.02)  # it became part of a road twice as long
    assert moves.covers(straight(-95.0, -94.92), old) == pytest.approx((1, 0.5), abs=0.02)  # it was cut in half
    assert moves.covers(old, straight(-95.0, -94.96, lat=31.01)) == (0, 0)


def test_a_road_split_in_three_is_for_the_owner():
    """A verdict on 9 km doesn't say which 3 km it was about, and each piece lies wholly on the old road."""
    old, piece = straight(-95.0, -94.91), straight(-94.97, -94.94)
    of_new, of_old = moves.covers(old, piece)
    assert of_new > 0.99 and of_old == pytest.approx(1 / 3, abs=0.02)
    where = ({"old": "piece"}, moves.merge_covers({}, {"old": ["piece", of_new, of_old]}, {"old": "piece"}))
    assert moves.carried({"old": "gravel"}, where) == {"old": "gravel"}
    assert moves.to_check({"old": "gravel"}, where) == [("old", "piece", 1.0, pytest.approx(1 / 3, abs=0.02))]


WHERE = ({"old1": "new1", "old2": "new2", "old3": "new3", "old4": "new4"},
         {"old1": ["new1", 0.91, 0.95], "old2": ["new2", 0.65, 1.0], "old4": ["elsewhere", 1.0, 1.0]})


def test_a_verdict_follows_only_a_road_thats_mostly_the_same():
    said = {"old1": "gravel", "old2": "rough", "old3": "good", "old4": "good", "here": "good"}
    got = moves.carried(said, WHERE)
    assert got["new1"] == "gravel" and got["here"] == "good"
    assert not {"new2", "new3", "new4"} & set(got)
    # The rest is for the owner: too little in common, or nobody measured it.
    assert moves.to_check(said, WHERE) == [
        ("old2", "new2", 0.65, 1.0), ("old3", "new3", None, None), ("old4", "new4", None, None)]
    # What was said about the new road itself stands, and settles the question.
    settled = {**said, "new1": "good", "new2": "rough"}
    assert moves.carried(settled, WHERE)["new1"] == "good"
    assert [x[0] for x in moves.to_check(settled, WHERE)] == ["old3", "old4"]


def test_shares_add_up_over_two_moves():
    earlier = {"a": ["b", 0.9, 1.0], "x": ["y", 0.9, 0.8]}
    assert moves.merge_covers(earlier, {"b": ["c", 0.5, 0.7]}, {"a": "c", "b": "c", "x": "y", "q": "c"}) == {
        "a": ["c", 0.45, 0.7], "b": ["c", 0.5, 0.7], "x": ["y", 0.9, 0.8]}
    assert moves.merge_covers(earlier, {}, {"a": "c"}) == {}  # the second step wasn't measured


def test_the_saved_shares_fit_the_release():
    cover = json.loads(moves.COVER.read_text(encoding="utf-8"))
    moved = json.loads(moves.MOVED.read_text(encoding="utf-8"))
    assert cover and all(0 <= a <= 1 and 0 <= b <= 1 and moved.get(old) == new for old, (new, a, b) in cover.items())


def test_photo_notes_follow_the_road_too(tmp_path, monkeypatch):
    monkeypatch.setattr(moves, "load_moves", lambda: WHERE)
    (tmp_path / "tx").mkdir()
    roads = [{"id": i, "category": "drivers", "excluded": [], "pavement": {}} for i in ("new1", "new2")]
    (tmp_path / "tx" / "export.json").write_text(json.dumps({"roads": roads}), encoding="utf-8")
    (tmp_path / "scores.json").write_text(json.dumps({"scores": {"old1": 0.95, "old2": 0.95}}), encoding="utf-8")
    photos.apply(tmp_path, tmp_path / "scores.json", [])
    got = json.loads((tmp_path / "tx" / "export.json").read_text(encoding="utf-8"))["roads"]
    assert [r["category"] for r in got] == ["unsure", "drivers"]


# ---- 6: short downloads ----

def fake_server(monkeypatch, module, answer):
    """urlopen answers from `answer(url)` (JSON), with no waiting between tries."""
    class Reply:
        def __init__(self, d):
            self.d = d

        def __enter__(self):
            return self

        def __exit__(self, *_):
            return False

        def read(self, *_):
            return json.dumps(self.d).encode()

    asked = []

    def urlopen(req, timeout=0):
        asked.append(req.full_url)
        return Reply(answer(req.full_url))

    monkeypatch.setattr(module.urllib.request, "urlopen", urlopen)
    monkeypatch.setattr(module.time, "sleep", lambda s: None)
    return asked


def hpms_region(tmp_path, monkeypatch):
    monkeypatch.setattr("pipeline.config.DATA_DIR", tmp_path)
    monkeypatch.setattr(hpms, "fields_for", lambda st: tuple(hpms.FIELDS))
    return load_region("ri")


def sections(n, start=0):
    return {"features": [{"type": "Feature", "geometry": {"type": "LineString", "coordinates": [[0, 0], [1, 1]]}, "properties": {}}
                         for _ in range(start, n)]}


def test_an_error_page_is_asked_for_again(tmp_path, monkeypatch):
    region, bad = hpms_region(tmp_path, monkeypatch), [1, 1]

    def answer(url):
        if "returnCountOnly" in url:
            return {"count": 3000}
        if "resultOffset=2000" in url:
            return {"error": {"code": 500}} if bad and bad.pop() else sections(1000)
        return sections(2000)

    fake_server(monkeypatch, hpms, answer)
    hpms.download(region)
    saved = json.loads(hpms.cache_path(region, "RI").read_text(encoding="utf-8"))
    assert len(saved["features"]) == 3000 and not bad


def test_a_short_download_is_not_saved(tmp_path, monkeypatch):
    region = hpms_region(tmp_path, monkeypatch)
    fake_server(monkeypatch, hpms, lambda url: {"count": 3000} if "returnCountOnly" in url
                else sections(2000) if "resultOffset=0" in url else sections(0))
    with pytest.raises(RuntimeError, match="3000 sections here but 2000"):
        hpms.download(region)
    assert not hpms.cache_path(region, "RI").exists()


def test_the_backup_source_is_counted_too(tmp_path, monkeypatch):
    region = hpms_region(tmp_path, monkeypatch)
    dest = tmp_path / "ri.geojson"
    fake_server(monkeypatch, hpms, lambda url: [{"n": "5"}] if ".json?" in url else sections(4))
    with pytest.raises(RuntimeError, match="5 sections here but 4"):
        hpms._download_open_data("RI", region.bbox, dest)
    assert not dest.exists()


def test_a_short_sign_survey_keeps_the_old_file(tmp_path, monkeypatch):
    saved = tmp_path / "la.json"
    saved.write_text("old", encoding="utf-8")
    monkeypatch.setattr(signs, "path", lambda st: saved)
    sign = {"attributes": {"RouteID": "1", "SpeedLimit": 45, "DataYear": 2018}, "geometry": {"x": -92, "y": 31}}
    count = [3]
    fake_server(monkeypatch, signs, lambda url: {"count": count[0]} if "returnCountOnly" in url
                else {"features": [sign] * 2 if "resultOffset=0&" in url else []})
    with pytest.raises(RuntimeError, match="3 signs but 2"):
        signs.fetch("Louisiana")
    fake_server(monkeypatch, signs, lambda url: {"error": {"code": 500}})
    with pytest.raises(RuntimeError, match="didn't download"):
        signs.fetch("Louisiana")
    assert saved.read_text(encoding="utf-8") == "old"
    count[0] = 2
    fake_server(monkeypatch, signs, lambda url: {"count": 2} if "returnCountOnly" in url else {"features": [sign] * 2})
    signs.fetch("Louisiana")
    assert len(json.loads(saved.read_text(encoding="utf-8"))) == 2


# ---- 7 and 8: an export knows what it was built from ----

@pytest.fixture
def stamped(tmp_path, monkeypatch):
    """A small pipeline folder, and an export of Rhode Island built from it."""
    pkg = tmp_path / "pipeline"
    (pkg / "tables").mkdir(parents=True)
    for name in ("build.py", "scoring.toml", "photos.py", "tables/typical_limits.json", "tables/moved_cover.json"):
        (pkg / name).write_text("1\n", encoding="utf-8")
    monkeypatch.setattr(inputs, "PACKAGE", pkg)
    monkeypatch.setattr(inputs, "build_inputs", lambda f=inputs.build_inputs: f(pkg))
    monkeypatch.setattr(inputs, "REVIEW_DIR", tmp_path)
    monkeypatch.setattr(members, "path", lambda: tmp_path / "road_community.json")
    monkeypatch.setattr(members, "checks_path", lambda: tmp_path / "road_checks.json")
    monkeypatch.setattr(moves, "load_moves", lambda: WHERE)
    out = tmp_path / "out" / "ri"
    out.mkdir(parents=True)
    (out / "export.json").write_text("{}", encoding="utf-8")
    inputs.save(out, inputs.current("ri"), ["aaaaaaaaaaaa", "new1", "new2"])
    return tmp_path, pkg, out / "export.json"


def test_scenic_and_photos_dont_make_an_old_export_look_new(stamped):
    _, pkg, export = stamped
    assert inputs.stale_because(export, "ri") is None
    (pkg / "build.py").write_text("2\n", encoding="utf-8")
    time.sleep(0.01)
    export.write_text('{"scenic_version": 2}', encoding="utf-8")  # rewritten later than the code
    assert inputs.stale_because(export, "ri") == "changed since it was built: build.py"


def test_a_table_makes_an_export_stale_but_later_steps_dont(stamped):
    _, pkg, export = stamped
    (pkg / "photos.py").write_text("2\n", encoding="utf-8")
    (pkg / "tables" / "moved_cover.json").write_text("2\n", encoding="utf-8")
    (pkg / "build.py").write_bytes(b"1\r\n")  # only the line endings
    assert inputs.stale_because(export, "ri") is None
    (pkg / "tables" / "typical_limits.json").write_text("2\n", encoding="utf-8")
    assert "tables/typical_limits.json" in inputs.stale_because(export, "ri")


def test_what_people_said_makes_only_their_states_stale(stamped):
    folder, _, export = stamped
    verdict = lambda d: (folder / "verdicts.json").write_text(json.dumps(d), encoding="utf-8")  # noqa: E731
    verdict({"bbbbbbbbbbbb": {"verdict": "gravel"}})  # a road in another state
    assert inputs.stale_because(export, "ri") is None
    verdict({"aaaaaaaaaaaa": {"verdict": "gravel"}})
    assert "1 of its roads" in inputs.stale_because(export, "ri")
    verdict({"old2": {"verdict": "gravel"}})  # moved, but the new road is mostly another one
    assert inputs.stale_because(export, "ri") is None
    verdict({"old1": {"verdict": "gravel"}})  # moved here in the last release
    assert "1 of its roads" in inputs.stale_because(export, "ri")


def test_one_more_report_of_the_same_thing_changes_nothing(stamped):
    folder, _, export = stamped

    def reports(n, fetched):
        row = {"limit": 45, "limit_reports": n, "pavement": {}}
        (folder / "road_community.json").write_text(json.dumps({"fetched": fetched, "roads": {"aaaaaaaaaaaa": row}}), encoding="utf-8")

    reports(1, "2026-12-01 10:00")
    assert inputs.stale_because(export, "ri") is None
    reports(2, "2026-12-01 10:00")
    assert inputs.stale_because(export, "ri") is not None
    inputs.save(export.parent, inputs.current("ri"), ["aaaaaaaaaaaa"])
    reports(3, "2026-12-13 10:00")
    assert inputs.stale_because(export, "ri") is None


def test_an_export_from_before_says_why_its_built_again(stamped):
    _, _, export = stamped
    export.with_name(inputs.NAME).unlink()
    why = inputs.stale_because(export, "ri")
    assert "every state is built again once" in why and "expected" in why
    export.with_name(inputs.NAME).write_text("{", encoding="utf-8")
    assert "can't be read" in inputs.stale_because(export, "ri")


def test_old_members_reports_stop_a_rebuild(stamped):
    folder, _, _ = stamped
    rn = script("rebuild_national")
    now = time.mktime(time.strptime("2026-12-13 10:00", "%Y-%m-%d %H:%M"))
    assert "No members' reports" in rn.members_problem(now)
    for name, key, fetched in (("road_community", "roads", "2026-12-12 10:00"), ("road_checks", "checks", "2026-12-12 10:00")):
        (folder / f"{name}.json").write_text(json.dumps({"fetched": fetched, key: {}}), encoding="utf-8")
    assert rn.members_problem(now) is None
    (folder / "road_checks.json").write_text(json.dumps({"fetched": "2026-11-13 10:00", "checks": {}}), encoding="utf-8")
    assert "30 days old" in rn.members_problem(now)


# ---- 9, 12, 13, 15: the merge and the checks around it ----

def road(rid, lon=-71.5, ways=(1, 2), **kw):
    xs = np.linspace(lon, lon + 0.04, 30)
    pts = [(round(float(x), 5), round(41.5 + 0.002 * math.sin(i), 5)) for i, x in enumerate(xs)]
    k = math.cos(math.radians(41.5))
    long = sum(math.hypot((b[0] - a[0]) * k, b[1] - a[1]) for a, b in zip(pts, pts[1:])) * 111_320
    scores = {"twisty": 60, "speed": 50, "pavement": 70, "flow": 80, "elevation": 30, "scenic": 40, "quiet": 60, "surface": 90, "pavement_known": 1}
    scores["overall"] = round(build.overall_score(scores, CFG["overall"]))
    r = {
        "id": rid, "name": f"Road {rid}", "ref": None, "near": "Town", "state": "Rhode Island", "status": "candidate", "category": "drivers",
        "excluded": [], "checked": None, "length_m": round(long), "scores": scores,
        "speed": {"min": 45, "max": 45, "units": "mph", "source": "posted", "text": "45 mph posted", "note": None},
        "pavement": {"measured": True, "maintained_by": "state"}, "start": list(pts[0]), "end": list(pts[-1]),
        "bbox": [pts[0][0], 41.49, pts[-1][0], 41.51], "line": polyline.encode(pts), "osm_way_ids": list(ways),
    }
    return {**r, **kw}


A, B, C = "aa0000000001", "bb0000000002", "cc0000000003"


@pytest.fixture
def merge(tmp_path, monkeypatch):
    """`tiles` on made-up exports, in a folder of its own."""
    monkeypatch.setattr(tiles, "OUT", tmp_path / "out")
    monkeypatch.setattr(tiles, "DEST", tmp_path / "public" / "us")
    monkeypatch.setattr(nicknames, "APP", tmp_path / "roadNicks.json")  # or a test empties the app's real one
    monkeypatch.setattr(moves, "COVER", tmp_path / "moved_cover.json")
    monkeypatch.setattr(moves, "MOVED", tmp_path / "public" / "us" / "moved.json")
    monkeypatch.setattr(inputs, "RELEASE_PEOPLE", tmp_path / "release_people.json")
    monkeypatch.delenv("SUNDAY_LINE_ALLOW_MIXED", raising=False)
    monkeypatch.setenv("SUNDAY_LINE_ALLOW_SHRINK", "1")

    def export(st, roads, version=CFG["version"]):
        d = tmp_path / "out" / st
        d.mkdir(parents=True, exist_ok=True)
        (d / "export.json").write_text(json.dumps({"scoring_version": version, "license": "", "generated": "2026-12-13", "roads": roads}), encoding="utf-8")

    return tmp_path, export


def moved_in(folder):
    return json.loads((folder / "public" / "us" / "moved.json").read_text(encoding="utf-8"))


def test_short_roads_are_in_the_squares_but_not_the_top_lists(merge):
    """Plan 76: a mile is enough for the driver's list, not for the lists of the best."""
    folder, export = merge
    out = {"category": "other", "excluded": ["speed limit under 30 mph on much of it"]}
    export("ri", [road(A), road(B, lon=-71.2, ways=[8], length_m=1700), road(C, lon=-71.0, ways=[9], length_m=1700, **out)])
    tiles.tiles()
    us = folder / "public" / "us"
    everywhere = "".join(p.read_text(encoding="utf-8") for p in (us / "cells").rglob("*.json"))
    assert A in everywhere and B in everywhere and C not in everywhere
    tops = (us / "top.json").read_text(encoding="utf-8") + (us / "states.json").read_text(encoding="utf-8")
    assert A in tops and B not in tops


def test_a_merge_writes_a_whole_release(merge):
    folder, export = merge
    export("ri", [road(A), road(C, lon=-71.2, ways=[9])])
    tiles.tiles()
    us = folder / "public" / "us"
    assert check.release_problems(us) == []
    assert {p.name for p in us.iterdir()} == {*tiles.RELEASE, "nicknames.json"} and [p.name for p in us.parent.iterdir()] == ["us"]
    export("ri", [road(B), road(C, lon=-71.2, ways=[9])])  # the same road under a new ID
    tiles.tiles()
    assert check.release_problems(us) == [] and moved_in(folder) == {A: B}
    assert json.loads(moves.COVER.read_text(encoding="utf-8")) == {A: [B, 1.0, 1.0]}


@pytest.mark.parametrize("stop_at", ["_names", "road_names", "write_state_tops", "swap_in"])
def test_a_merge_that_stops_keeps_the_last_release_and_every_old_link(merge, monkeypatch, stop_at):
    folder, export = merge
    us = folder / "public" / "us"
    export("ri", [road(A)])
    tiles.tiles()
    before = {p: p.read_bytes() for p in us.rglob("*.json")}
    export("ri", [road(B)])

    def stop(*_a, **_k):
        raise RuntimeError("the PC went down")

    with monkeypatch.context() as m:
        m.setattr(tiles, stop_at, stop)
        with pytest.raises(RuntimeError):
            tiles.tiles()
    assert {p: p.read_bytes() for p in us.rglob("*.json")} == before
    tiles.tiles()
    assert moved_in(folder) == {A: B}


@pytest.mark.parametrize("moved_in_first", range(1, len(tiles.RELEASE)))
def test_a_stop_while_moving_in_is_caught_and_mended(merge, monkeypatch, moved_in_first):
    """Even in the moment the new files take their places: publishing refuses, and the next merge puts it right."""
    folder, export = merge
    export("ri", [road(A)])
    tiles.tiles()
    export("ri", [road(B, lon=-72.5), road(C, lon=-71.2, ways=[9])])
    with monkeypatch.context() as m:
        m.setattr(tiles, "RELEASE", (*tiles.RELEASE[:moved_in_first], "stops here"))
        with pytest.raises(FileNotFoundError):
            tiles.tiles()
    assert check.release_problems(folder / "public" / "us")
    tiles.tiles()
    assert check.release_problems(folder / "public" / "us") == [] and moved_in(folder) == {A: B}


def test_half_a_release_isnt_published(merge, monkeypatch, capsys):
    folder, export = merge
    export("ri", [road(A)])
    tiles.tiles()
    us = folder / "public" / "us"
    cell = next(p for p in (us / "cells").glob("*.json") if not p.name.startswith("names-"))
    cell.write_text(json.dumps({"roads": []}), encoding="utf-8")
    pc = script("publish_cells")
    checkout = folder / "checkout"
    (checkout / ".git").mkdir(parents=True)
    (checkout / "cells").mkdir()
    (checkout / "cells" / "keep.json").write_text("{}", encoding="utf-8")
    monkeypatch.setattr(pc, "CELLS", us / "cells")
    monkeypatch.setattr(pc, "git", lambda *a: pytest.fail("nothing may be committed"))
    monkeypatch.setattr(sys, "argv", ["publish_cells.py", "--repo", str(checkout)])
    assert pc.main() == 1
    assert "nothing published" in capsys.readouterr().err and (checkout / "cells" / "keep.json").exists()
    # Nor without the map's small squares (plan 67).
    for f in (us / "map").glob("*.json"):
        f.unlink()
    assert pc.main() == 1
    assert "no squares in" in capsys.readouterr().err and (checkout / "cells" / "keep.json").exists()


def test_two_scoring_versions_dont_make_one_release(merge, monkeypatch):
    folder, export = merge
    export("ri", [road(A)])
    export("de", [road(C, lon=-75.5, ways=[9])], "4.4-draft")
    with pytest.raises(SystemExit, match="4.4-draft: de"):
        tiles.tiles()
    assert not (folder / "public").exists()
    monkeypatch.setenv("SUNDAY_LINE_ALLOW_MIXED", "1")
    tiles.tiles()
    assert json.loads((folder / "public" / "us" / "index.json").read_text(encoding="utf-8"))["scoring_version"] == f"mixed: 4.4-draft, {CFG['version']}"


def test_the_under_30_reason_follows_the_score_shown():
    low = f"overall score under {CFG['categories']['min_overall']}"
    for overall, want in ((30, ("drivers", [])), (29, ("other", [low]))):
        r = {"excluded": [low], "category": "other", "pavement": {}, "scores": {"overall": overall}}
        rules.recategorize(r, CFG)
        assert (r["category"], r["excluded"]) == want
    r = {"excluded": [low, "tagged unpaved in OpenStreetMap"], "category": "gravel", "pavement": {}, "scores": {"overall": 40}}
    assert rules.recategorize(r, CFG) and (r["category"], r["excluded"]) == ("gravel", ["tagged unpaved in OpenStreetMap"])
    # A person's check stands, and so does a speed reason that only mentions a score.
    r = {"excluded": [low], "category": "other", "checked": "slow", "scores": {"overall": 60}}
    assert not rules.recategorize(r, CFG)
    slow = "speed limit under 35 mph and overall score under 45"
    r = {"excluded": [slow], "category": "other", "pavement": {}, "scores": {"overall": 40}}
    assert not rules.recategorize(r, CFG)


def test_check_passes_a_good_road_and_sees_damage():
    assert check.road_problems(road(A), CFG) == []
    s = road(A)["scores"]
    for changed, said in (
        ({"scores": {**s, "overall": s["overall"] + 16}}, "its parts give"),  # one flipped bit
        ({"scores": {**s, "twisty": 188}}, "twisty is 188"),
        ({"scores": {**s, "flow": float("nan")}}, "flow is nan"),
        ({"length_m": 35904}, "the line is"),
        ({"start": [-75.5, 41.5]}, "start and end"),
        ({"line": "_p~iF"}, "no line"),
        ({"category": "drivers", "excluded": ["speed limit under 30 mph"]}, "reasons against it"),
        ({"category": "other"}, "no reason"),
        ({"speed": {"min": 45, "max": 173, "units": "mph"}}, "speed limit 45 to 173"),
        ({"bins": {"d": [10, 10]}}, "sections add up"),
    ):
        assert any(said in p for p in check.road_problems(road(A, **changed), CFG)), said
    twice = {"scoring_version": CFG["version"], "roads": [road(A), road(A)]}
    assert any("twice" in p for p in check.export_problems(twice, CFG))
    # Two different roads between the same two junctions share an ID; that's not damage.
    twice["roads"][1] = road(A, lon=-71.501)
    assert check.export_problems(twice, CFG) == []


def test_the_manifest_is_written_only_when_all_is_well_and_sees_a_change(merge, capsys):
    folder, export = merge
    out, manifest = folder / "out", folder / "m.json"
    export("ri", [road(A, category="other")])
    assert not check.check_exports(out, manifest=manifest) and not manifest.exists()
    export("ri", [road(A)])
    (out / "ri" / "run.json").write_text('{"overture": false}', encoding="utf-8")
    assert not check.check_exports(out) and "without Overture" in capsys.readouterr().out
    (out / "ri" / "run.json").unlink()
    before = sorted(p for p in folder.rglob("*"))
    assert check.check_exports(out) and sorted(p for p in folder.rglob("*")) == before  # writes nothing by itself
    assert check.check_exports(out, manifest=manifest) and check.check_exports(out, against=manifest)
    export("ri", [road(A, name="Road X")])  # still a fine road, but not the one that was built
    assert not check.check_exports(out, against=manifest)
    assert not check.check_exports(out, only=["ri", "de"])  # a state that's missing


def test_building_twice_finds_a_difference(tmp_path, monkeypatch, capsys):
    monkeypatch.setattr("pipeline.config.DATA_DIR", tmp_path)
    monkeypatch.setattr(states, "DATA_DIR", tmp_path)
    monkeypatch.setattr(build, "DATA_DIR", tmp_path)
    for name in ("sweep_tmp", "get_buildings", "cleanup"):
        monkeypatch.setattr(states, name, lambda *a, **k: None)
    monkeypatch.setattr(states, "bbox_from_extract", lambda r: r)
    monkeypatch.setattr(fetch, "_download", lambda *a, **k: "up to date")
    monkeypatch.setattr(fetch, "fetch", lambda r: None)
    monkeypatch.setattr(hpms, "download", lambda r: None)
    monkeypatch.setattr(hpms, "download_newer", lambda r: None)
    made = []

    def fake_export(region):
        made.append(region.out_dir)
        region.out_dir.mkdir(parents=True, exist_ok=True)
        day = {"generated": f"2026-12-{12 + len(made)}"}  # past midnight between the two isn't a difference
        (region.out_dir / "export.json").write_text(json.dumps({**day, "roads": roads[len(made) - 1]}), encoding="utf-8")

    monkeypatch.setattr(build, "build", lambda r: [])
    monkeypatch.setattr("pipeline.export.export", fake_export)
    roads = [[road(A), road(C)], [road(A), road(C)]]
    assert states.repeat_check("ri")
    assert all((tmp_path / "repeat_check") in d.parents for d in made) and not (tmp_path / "out").exists()
    made.clear()
    roads = [[road(A), road(C)], [road(A), road(C, length_m=1)]]
    assert not states.repeat_check("ri") and C in capsys.readouterr().out


# ---- 11: downloads cut short ----

@pytest.fixture
def server():
    """A local web server: `body` is the file, `cut` how much of it arrives, `md5` what its checksum file says."""
    class H(http.server.BaseHTTPRequestHandler):
        body, cut, md5, asked = b"x" * 100_000, None, None, []

        def do_GET(self):
            H.asked.append(self.path)
            if self.path.endswith(".md5"):
                text = (H.md5 or "").encode()
                self.send_response(200 if text else 404)
                self.send_header("Content-Length", str(len(text)))
                self.end_headers()
                self.wfile.write(text)
                return
            if self.headers.get("If-Modified-Since"):
                self.send_response(304)
                self.end_headers()
                return
            self.send_response(200)
            self.send_header("Content-Length", str(len(H.body)))
            self.send_header("Last-Modified", "Sat, 12 Dec 2026 10:00:00 GMT")
            self.end_headers()
            self.wfile.write(H.body[:H.cut])

        def log_message(self, *a):
            pass

    H.asked = []
    s = http.server.ThreadingHTTPServer(("127.0.0.1", 0), H)
    threading.Thread(target=s.serve_forever, daemon=True).start()
    yield H, f"http://127.0.0.1:{s.server_address[1]}"
    s.shutdown()
    s.server_close()


def test_half_a_file_is_never_kept(server, tmp_path):
    h, url = server
    h.cut = 50_000
    dest = tmp_path / "x.tif"
    with pytest.raises(ConnectionError, match="50000 of 100000"):
        fetch._download_once(url + "/x.tif", dest)
    assert list(tmp_path.iterdir()) == []
    h.cut = None
    assert fetch._download_once(url + "/x.tif", dest) == "downloaded" and dest.stat().st_size == 100_000
    assert fetch._download_once(url + "/x.tif", dest) == "up to date"


def test_an_extract_has_to_match_its_checksum(server, tmp_path):
    h, url = server
    dest = tmp_path / "ri-latest.osm.pbf"
    h.md5 = "0" * 32 + "  ri-261212.osm.pbf"
    with pytest.raises(ConnectionError, match="checksum"):
        fetch._download_once(url + "/ri-latest.osm.pbf", dest)
    assert not dest.exists()
    h.md5 = hashlib.md5(h.body).hexdigest() + "  ri-261212.osm.pbf"
    assert fetch._download_once(url + "/ri-latest.osm.pbf", dest) == "downloaded"
    assert fetch._download_once(url + "/ri-latest.osm.pbf", dest) == "up to date"
    # A saved file that went bad is downloaded again, though the server has nothing newer.
    dest.write_bytes(b"y" + h.body[1:])
    assert fetch._download_once(url + "/ri-latest.osm.pbf", dest) == "downloaded"
    assert dest.read_bytes() == h.body
    # No checksum on the server: the length is all there is to go on.
    h.md5 = None
    dest.unlink()
    assert fetch._download_once(url + "/ri-latest.osm.pbf", dest) == "downloaded"


# ---- 14: no quiet fallbacks ----

def test_a_state_isnt_built_without_its_buildings(monkeypatch):
    from pipeline import overture

    region, tries = load_region("ri"), []
    monkeypatch.setattr(states.time, "sleep", lambda s: None)
    monkeypatch.delenv("SUNDAY_LINE_NO_OVERTURE", raising=False)

    def down(_r):
        tries.append(1)
        raise OSError("S3 is slow")

    monkeypatch.setattr(overture, "download", down)
    with pytest.raises(RuntimeError, match="no Overture buildings"):
        states.get_buildings(region)
    assert len(tries) == 3
    monkeypatch.setattr(overture, "download", lambda r: False)  # the package is missing
    with pytest.raises(RuntimeError):
        states.get_buildings(region)
    monkeypatch.setattr(overture, "download", lambda r: True)
    assert states.get_buildings(region) is True
    monkeypatch.setenv("SUNDAY_LINE_NO_OVERTURE", "1")
    assert states.get_buildings(region) is False


def test_the_pavement_fields_are_asked_for_until_the_server_says(monkeypatch):
    hpms.fields_for.cache_clear()
    bad = [1, 1]
    fake_server(monkeypatch, hpms, lambda url: {"error": {"code": 500}} if bad and bad.pop() else {"fields": [{"name": "IRI"}, {"name": "Rutting"}]})
    assert hpms.fields_for("PA")[-1] == "rutting" and "cracking_percent" not in hpms.fields_for("PA")
    hpms.fields_for.cache_clear()
    fake_server(monkeypatch, hpms, lambda url: {"error": {"code": 500}})
    with pytest.raises(RuntimeError):
        hpms.fields_for("PA")
    hpms.fields_for.cache_clear()


def test_outputs_can_go_somewhere_else(tmp_path):
    region = load_region("ri")
    assert dataclasses.replace(region, out_root=tmp_path).out_dir == tmp_path / "ri"
    assert region.out_dir.parts[-2:] == ("out", "ri")


# ---- the build itself, on a made-up map of three roads ----

def tiny_map() -> str:
    """Three twisty roads and two dirt tracks about 4 km long in Rhode Island, as an OpenStreetMap file."""
    rows, ways, n = [], [], 0
    for k, (lat, tags) in enumerate((
        (41.60, {"highway": "primary", "name": "Route Road", "ref": "US 6", "alt_name": "River Road;US 6", "old_name": "Post Road"}),
        (41.65, {"highway": "residential", "name": "Back Road"}),
        (41.70, {"highway": "tertiary", "name": "Measured Road"}),
        (41.75, {"highway": "track", "name": "Forest Road"}),
        (41.80, {"highway": "track", "name": "Rutted Track"}),
    )):
        refs = []
        for i in range(200):
            n += 1
            rows.append(f'<node id="{n}" version="1" lat="{lat + 0.0012 * math.sin(i / 5):.6f}" lon="{-71.6 + i * 0.00025:.6f}"/>')
            refs.append(f'<nd ref="{n}"/>')
        ways.append(f'<way id="{k + 1}" version="1">{"".join(refs)}{"".join(f"""<tag k="{a}" v="{b}"/>""" for a, b in tags.items())}</way>')
    # A numbered road and a street meet Route Road at its first point.
    rows.append(f'<node id="{n + 1}" version="1" lat="41.59" lon="-71.6"/>')
    ways += [f'<way id="{90 + k}" version="1"><nd ref="1"/><nd ref="{n + 1}"/><tag k="highway" v="secondary"/><tag k="{a}" v="{b}"/></way>'
             for k, (a, b) in enumerate((("name", "Elm Street"), ("ref", "RI 3;RI 4")))]
    return f'<osm version="0.6">{"".join(rows)}{"".join(ways)}</osm>'


def test_a_whole_small_build(tmp_path, monkeypatch):
    """Map to export: the owner from a twin record, the state's numbered route, a carried verdict."""
    from pipeline import export, overture

    for where in ("pipeline.config.DATA_DIR", "pipeline.build.DATA_DIR"):
        monkeypatch.setattr(where, tmp_path)
    monkeypatch.setattr(build, "REVIEW_DIR", tmp_path)
    monkeypatch.setattr(members, "path", lambda: tmp_path / "none.json")
    monkeypatch.setattr(members, "checks_path", lambda: tmp_path / "none.json")
    monkeypatch.setattr(overture, "path", lambda r, k: None)
    region = load_region("ri")
    raw = tmp_path / "raw" / "tiny.osm"
    raw.parent.mkdir(parents=True)
    (tmp_path / "tmp").mkdir()
    raw.write_text(tiny_map(), encoding="utf-8")
    monkeypatch.setattr(build, "osm_paths", lambda r: [raw])
    line = [[round(-71.6 + i * 0.00025, 6), round(41.70 + 0.0012 * math.sin(i / 5), 6)] for i in range(200)]
    both = [{"type": "Feature", "geometry": {"type": "LineString", "coordinates": line}, "properties": p}
            for p in ({"ownership": None, "routesigning": 4}, {"ownership": 1, "f_system": 5, "iri": 80})]
    saved = hpms.cache_path(region, "RI")
    saved.parent.mkdir(parents=True)
    saved.write_text(json.dumps({"features": both}), encoding="utf-8")

    monkeypatch.setattr(land_roads, "path", lambda kind: tmp_path / f"{kind}.gz")
    wavy = lambda lat: [[round(-71.6 + i * 0.00025, 6), round(lat + 0.0012 * math.sin(i / 5), 6)] for i in range(200)]  # noqa: E731
    # A forest keeps one track up for cars. The other, and a road, are for high clearance.
    for kind, rows in (("forest", [[3, 0, wavy(41.75)], [2, 0, wavy(41.80)], [2, 0, wavy(41.65)]]), ("park_roads", []), ("parks", [])):
        land_roads.path(kind).write_bytes(gzip.compress(json.dumps(rows).encode()))

    ids = {r["osm_name"]: r["id"] for r in build.build(region)}
    assert set(ids) == {"Route Road", "Back Road", "Measured Road", "Forest Road"}
    (tmp_path / "verdicts.json").write_text(json.dumps({"before": {"verdict": "gravel"}}), encoding="utf-8")
    monkeypatch.setattr(moves, "load_moves", lambda: ({"before": ids["Back Road"]}, {"before": [ids["Back Road"], 0.9]}))
    roads = {r["osm_name"]: r for r in build.build(region)}
    route, back, measured = (roads[k] for k in ("Route Road", "Back Road", "Measured Road"))
    assert route["speed_max"] == int(guess("ri", {"ref": "US 6"}, "primary")[0]) == 55
    assert measured["maintained_by"] == "state" and measured["iri"] == 80 and measured["pavement_measured"]
    assert measured["speed_max"] == int(guess("ri", {}, "tertiary", ownership=1)[0])
    dirt = roads["Forest Road"]
    assert dirt["gravel_road"] and not dirt["drivers_road"] and "unpaved in federal road data" in dirt["not_drivers_road_because"]
    assert [r["clearance"] for r in (route, back, measured, dirt)] == [None, "high", None, None]
    assert back["checked"] == "gravel" and back["not_drivers_road_because"] == ["gravel or dirt (checked by a person)"]
    export.export(region)
    assert check.check_exports(tmp_path / "out")
    out = {r["name"]: r for r in json.loads((region.out_dir / "export.json").read_text(encoding="utf-8"))["roads"]}
    assert out["Forest Road"]["category"] == "gravel" and "clearance" not in out["Forest Road"] and out["Back Road"]["clearance"] == "high"
    route = out["Route Road (US 6)"]
    west = 0 if route["start"][0] < route["end"][0] else 1
    assert route["meets"][west] == "RI 3" and route["meets"][1 - west] is None and "meets" not in out["Back Road"]
    assert sorted(route["also"]) == ["Post Road", "River Road"] and "also" not in out["Back Road"]
    assert json.loads((region.out_dir / "typical_numbered.json").read_text(encoding="utf-8")) == {}


# ---- a road that got its new ID in this very merge ----

@pytest.fixture
def notes(merge, monkeypatch):
    """`merge`, with people's and the photos' notes, and exports that say what they were built with."""
    folder, export = merge
    monkeypatch.setattr(check, "US", folder / "public" / "us")
    for mod in (check, inputs):
        monkeypatch.setattr(mod, "REVIEW_DIR", folder)
    monkeypatch.setattr(members, "path", lambda: folder / "road_community.json")
    monkeypatch.setattr(members, "checks_path", lambda: folder / "road_checks.json")
    scores = folder / "raw" / "naip" / "gravel_scores.json"
    scores.parent.mkdir(parents=True)

    def say(verdicts=None, reports=None, checks=None, photos=None):
        (folder / "verdicts.json").write_text(json.dumps({k: {"verdict": v} for k, v in (verdicts or {}).items()}), encoding="utf-8")
        (folder / "road_community.json").write_text(json.dumps({"roads": reports or {}}), encoding="utf-8")
        (folder / "road_checks.json").write_text(json.dumps({"checks": checks or {}}), encoding="utf-8")
        scores.write_text(json.dumps({"scores": photos or {}}), encoding="utf-8")

    def built(st, roads):
        """A state built with what's known now, as `state` does."""
        export(st, roads)
        inputs.save(folder / "out" / st, inputs.current(st), [r["id"] for r in roads])

    say()
    return folder, say, built, scores


def kinds(scores):
    return {k: [(r["old"], r["new"], r["kind"]) for r in rows] for k, rows in check.moved_report(scores).items()}


AGREED = {"limit": 40, "limit_reports": 3, "pavement": {}}


@pytest.mark.parametrize("kind, said", [
    ("verdict", {"verdicts": {A: "gravel"}}),
    ("accepted check", {"checks": {A: ["rough"]}}),
    ("members' reports", {"reports": {A: AGREED}}),
])
def test_a_note_that_missed_its_roads_new_id_is_named(notes, kind, said):
    folder, say, built, scores = notes
    say(**said)
    far = road(C, lon=-75.5, ways=[9])
    built("ri", [road(A)])
    built("de", [far])
    tiles.tiles()
    assert check.not_in_release(scores, folder / "out") == ([], [])  # nothing moved
    built("ri", [road(B)])  # the rebuild that gives it a new ID can't know that yet
    tiles.tiles()
    assert kinds(scores) == {"check": [], "waiting": [(A, B, kind)], "in": []}
    rows, states_again = check.not_in_release(scores, folder / "out")
    assert [r["new"] for r in rows] == [B] and rows[0]["state"] == "Rhode Island" and states_again == ["ri"]
    # Only that state is built again, then nothing is left over.
    assert "1 of its roads" in inputs.stale_because(folder / "out" / "ri" / "export.json", "ri")
    assert inputs.stale_because(folder / "out" / "de" / "export.json", "de") is None
    built("ri", [road(B)])
    assert kinds(scores)["waiting"]  # built, but not merged yet
    tiles.tiles()
    assert kinds(scores) == {"check": [], "waiting": [], "in": [(A, B, kind)]}
    assert check.not_in_release(scores, folder / "out") == ([], [])
    assert inputs.stale_because(folder / "out" / "ri" / "export.json", "ri") is None


def test_one_members_report_holds_nothing_up(notes):
    folder, say, built, scores = notes
    say(reports={A: {**AGREED, "limit_reports": 1}})
    for rid in (A, B):
        built("ri", [road(rid)])
        tiles.tiles()
    assert kinds(scores) == {"check": [], "waiting": [], "in": []}


def test_a_photo_note_waits_for_photos_apply_not_a_build(notes):
    folder, say, built, scores = notes
    say(photos={A: 0.95, C: 0.95})
    unmeasured = {"pavement": {"measured": False, "maintained_by": "county"}}
    other = lambda rid: road(rid, lon=-71.2, ways=[9])  # noqa: E731 - measured paved, so photos don't count
    built("ri", [road(A, **unmeasured), other(C)])
    photos.apply(folder / "out", scores, [])
    tiles.tiles()
    built("ri", [road(B, **unmeasured), other("dd0000000004")])
    photos.apply(folder / "out", scores, [])
    tiles.tiles()
    rows, states_again = check.not_in_release(scores, folder / "out")
    assert [(r["old"], r["new"], r["kind"]) for r in rows] == [(A, B, "aerial photos")] and states_again == []
    photos.apply(folder / "out", scores, [])
    tiles.tiles()
    assert kinds(scores) == {"check": [], "waiting": [], "in": [(A, B, "aerial photos")]}


def test_check_moved_lists_split_and_lost_roads(notes, capsys):
    folder, say, built, scores = notes
    say(verdicts={A: "gravel", C: "rough"})
    whole = road(A)
    pts = polyline.decode(whole["line"])
    built("ri", [whole, road(C, lon=-71.2, ways=[9])])
    tiles.tiles()
    pieces = [road(f"ee000000000{i}", line=polyline.encode(pts[i * 10:i * 10 + 11]), ways=[1, 2]) for i in range(3)]
    built("ri", pieces)  # A was split in three; C is gone from the map
    tiles.tiles()
    got = {r["old"]: r for r in check.moved_report(scores)["check"]}
    assert set(got) == {A, C} and got[C]["new"] is None
    assert got[A]["of_new"] > 0.99 and got[A]["of_old"] == pytest.approx(1 / 3, abs=0.05)
    assert check.not_in_release(scores, folder / "out") == ([], [])  # his to decide, so it doesn't stop a release
    check.print_moved()
    said = capsys.readouterr().out
    assert "roads next to it" in said and "no road today" in said


def test_a_rebuild_stops_before_publishing_until_the_notes_are_on(notes, monkeypatch):
    folder, say, built, scores = notes
    say(verdicts={A: "gravel"})
    built("ri", [road(A)])
    tiles.tiles()
    built("ri", [road(B)])
    rn = script("rebuild_national")
    monkeypatch.setattr(rn, "ORDER", ["ri"])
    monkeypatch.setenv("SUNDAY_LINE_DATA", str(folder))
    monkeypatch.setattr(sys, "argv", ["rebuild_national.py", "--repeat", "", "--old-members"])

    class Done:
        def __init__(self, cmd, **kw):
            pass

        def wait(self):
            return 0

    def call(cmd, **kw):
        if cmd[-1] == "tiles":
            tiles.tiles()
        return 0

    monkeypatch.setattr(rn.subprocess, "Popen", Done)
    monkeypatch.setattr(rn.subprocess, "call", call)
    assert rn.main() == 1
    log = (folder / "rebuild_national.log").read_text(encoding="utf-8")
    assert "NOT READY TO PUBLISH" in log and "builds ri again" in log and B in log and "all done" not in log
    built("ri", [road(B)])
    assert rn.main() == 0
    assert "all done" in (folder / "rebuild_national.log").read_text(encoding="utf-8")


def test_the_release_record_doesnt_make_exports_stale():
    assert "release_people.json" in inputs.TABLES_AFTER_EXPORT
