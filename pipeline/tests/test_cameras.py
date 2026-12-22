import json

from pipeline.cameras import directions, main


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
