import json

from pipeline.cameras import details, directions, main


def test_plain_and_compass_directions():
    assert directions("25") == [25]
    assert directions("NE") == [45]
    assert directions("nw") == [315]
    assert directions("359.6") == [0]


def test_lists_ranges_and_repeats():
    assert directions("40;100;160") == [40, 100, 160]
    assert directions("0;0;0") == [0]
    assert directions("228-273") == [250]
    # A range across north takes the short way round.
    assert directions("337-22") == [0]


def test_missing_or_odd_values_give_no_direction():
    assert directions(None) == []
    assert directions("") == []
    assert directions("forward") == []
    assert directions("90;up") == [90]


def test_squares_hold_every_camera_once(tmp_path):
    cams = [[-93.7, 32.4, 90], [-93.1, 32.9], [-92.9, 32.4, 10, 200]]
    (tmp_path / "cameras.json").write_text(json.dumps({"cameras": cams}), encoding="utf-8")
    out = tmp_path / "cams"
    out.mkdir()
    (out / "10_-10.json").write_text("{}", encoding="utf-8")  # last week's, now empty
    assert main(["squares", str(tmp_path / "cameras.json"), str(out)]) == 0
    assert json.loads((out / "index.json").read_text())["squares"] == {"32_-93": 1, "32_-94": 2}
    assert json.loads((out / "32_-94.json").read_text())["cameras"] == cams[:2]
    assert sorted(p.name for p in out.iterdir()) == ["32_-93.json", "32_-94.json", "index.json"]


def test_details_are_short_and_skip_what_nobody_mapped():
    assert details({"manufacturer": "Flock Safety", "operator": "City  of\nBossier", "camera:mount": "pole:camera"}) == [
        "Flock Safety", "City of Bossier", "pole"]
    assert details({"brand": "Neology, Inc.", "operator": "unknown", "camera:mount": "traffic_signals"}) == ["Neology, Inc.", "", "traffic signals"]
    assert details({"operator": "x" * 200}) == ["", "x" * 60, ""]


def test_a_tapped_camera_finds_its_details(tmp_path):
    (tmp_path / "a.osm").write_text("""<osm version="0.6">
      <node id="7" lat="32.6154254" lon="-93.7121904" version="3" timestamp="2026-11-19T18:00:03Z">
        <tag k="surveillance:type" v="ALPR"/><tag k="manufacturer" v="Flock Safety"/><tag k="direction" v="235"/><tag k="surveillance:zone" v="traffic"/></node>
      <node id="8" lat="32.7" lon="-93.8" version="1"><tag k="surveillance:type" v="camera"/></node>
    </osm>""", encoding="utf-8")
    assert main([str(tmp_path / "a.osm"), str(tmp_path / "cameras.json")]) == 0
    assert main(["squares", str(tmp_path / "cameras.json"), str(tmp_path / "cams")]) == 0
    dots = json.loads((tmp_path / "cams" / "32_-94.json").read_text())["cameras"]
    info = json.loads((tmp_path / "cams" / "info" / "32_-94.json").read_text())["cameras"]
    assert dots == [[-93.71219, 32.61543, 235]]
    # The same place to the digit: that's how the app matches them.
    assert info == [[-93.71219, 32.61543, 7, "Flock Safety", "", "", "2026-11", "traffic"]]
