"""The zoomed-out map's tiles (pipeline/far.py): what's in them, read back."""
import gzip

import numpy as np

from pipeline.far import EXTENT, mercator, score_in, square, thin, view_tiles


def fields(b: bytes):
    i = 0

    def varint():
        nonlocal i
        n = shift = 0
        while True:
            c = b[i]
            i += 1
            n |= (c & 127) << shift
            shift += 7
            if c < 128:
                return n

    while i < len(b):
        key = varint()
        if key & 7 == 0:
            yield key >> 3, varint()
        else:
            size = varint()
            yield key >> 3, b[i:i + size]
            i += size


def ints(b: bytes) -> list[int]:
    return [v for _, v in fields(b"".join(b"\x08" + part for part in split(b)))]


def split(b: bytes):
    start = 0
    for i, c in enumerate(b):
        if c < 128:
            yield b[start:i + 1]
            start = i + 1


def read(path):
    layer = next(v for k, v in fields(gzip.decompress(path.read_bytes())) if k == 3)
    keys, values, feats = [], [], []
    for k, v in fields(layer):
        if k == 3:
            keys.append(v.decode())
        elif k == 4:
            values.append(next(fields(v))[1])
        elif k == 2:
            feats.append(dict(fields(v)))
        elif k == 5:
            assert v == EXTENT
    out = []
    for f in feats:
        tags, geo = ints(f[2]), ints(f[4])
        lines, i, x, y = [], 0, 0, 0
        while i < len(geo):
            cmd, n = geo[i] & 7, geo[i] >> 3
            i += 1
            for _ in range(n):
                x += (geo[i] >> 1) ^ -(geo[i] & 1)
                y += (geo[i + 1] >> 1) ^ -(geo[i + 1] & 1)
                i += 2
                if cmd == 1:
                    lines.append([])
                lines[-1].append((x, y))
        out.append((f.get(1), {keys[a]: values[b] for a, b in zip(tags[::2], tags[1::2])}, lines))
    return out


def road(score, rid, coords):
    return (score, rid, mercator(np.array(coords)), {"len": 42, "sq": square([-83.6, 35.4, -83.4, 35.6])})


def test_roads_come_back_with_id_score_length_and_square(tmp_path):
    view_tiles("drivers", [road(82, "be7cd41f5829", [(-83.6, 35.4), (-83.5, 35.6), (-83.4, 35.5)])], tmp_path)
    ((rid, props, lines),) = read(tmp_path / "drivers/6/17/25.pbf")
    assert rid == int("be7cd41f5829", 16)
    assert props == {"score": 82, "len": 42, "sq": 35 * 360 + (-84 + 180)}
    x, y = lines[0][0]
    want = mercator(np.array([(-83.6, 35.4)]))[0] * 64
    assert abs(17 + x / EXTENT - want[0]) < 1e-3 and abs(25 + y / EXTENT - want[1]) < 1e-3
    assert len(lines[0]) == 3


def test_a_road_across_two_tiles_is_in_both(tmp_path):
    edge = 18 / 64 * 360 - 180
    view_tiles("drivers", [road(60, "0" * 11 + "1", [(edge - 0.2, 35.5), (edge + 0.2, 35.5)])], tmp_path)
    assert (tmp_path / "drivers/6/17/25.pbf").exists() and (tmp_path / "drivers/6/18/25.pbf").exists()


def test_far_out_roads_are_grouped_by_score_and_hidden_ones_left_out(tmp_path):
    line = [(-83.6, 35.4), (-83.4, 35.5)]
    rows = [road(82, "a" * 12, line), road(50, "b" * 12, line), road(50, "c" * 12, [(-81.6, 35.4), (-81.4, 35.5)])]
    assert [r[1][0] for r in thin(rows, 4)] == ["a", "c"]
    view_tiles("drivers", rows, tmp_path)
    got = [(rid, p) for rid, p, _ in read(tmp_path / "drivers/4/4/6.pbf")]
    assert got == [(None, {"score": 50}), (None, {"score": 82})]


def test_views_match_the_app():
    r = {"category": "drivers", "excluded": [], "scores": {"overall": 60, "scenic": 49, "twisty": 70}}
    assert score_in("drivers", r) == 60 and score_in("scenic", r) is None and score_in("gravel", r) is None
    r["scores"]["scenic"] = 50
    assert score_in("scenic", r) == 50
    assert score_in("scenic", {**r, "category": "other", "excluded": ["neighborhood street"]}) is None
    assert score_in("gravel", {**r, "category": "gravel"}) == 70
    assert score_in("bounties", r) is None and score_in("bounties", {**r, "category": "unsure"}) == 60


def test_the_farthest_zooms_have_the_roads_too(tmp_path):
    # A phone showing the whole country with Alaska is under zoom 2 (plan 88).
    view_tiles("drivers", [road(82, "a" * 12, [(-83.6, 35.4), (-83.4, 35.5)])], tmp_path)
    for tile in ("0/0/0", "1/0/0"):
        assert [p for _, p, _ in read(tmp_path / f"drivers/{tile}.pbf")] == [{"score": 82}]
