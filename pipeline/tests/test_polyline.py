import random

import numpy as np

from pipeline import polyline
from pipeline.export import encode_polyline
from pipeline.scenic import decode_polyline as scenic_decode

GOOGLE = "_p~iF~ps|U_ulLnnqC_mqNvxq`@"
GOOGLE_POINTS = [(-120.2, 38.5), (-120.95, 40.7), (-126.453, 43.252)]

# Strings the old copies (export.encode_polyline and tiles._encode, before
# pipeline/polyline.py) produced for these lines; both gave the same string.
OLD_OUTPUT = [
    ([(-93.75049, 32.52515), (-93.74, 32.53), (-93.73123, 32.5401)], "eqoeEpse{Pi]q`Ac~@yu@"),
    ([(-122.41942, 37.77493), (-122.41942, 37.77493), (-122.41942, 37.77493), (-122.4, 37.8)],
     "i|peFj`ejV????u{CkxB"),
    ([(151.20929, -33.86882), (151.21, -33.87), (0.0, 0.0), (-0.000004, 0.000006)], "b_vmEaa|y[jFmCofvmEne|y[A?"),
    # Halfway cases: Python's round() (half to even, on the float) decides these.
    ([(-80.000005, 40.000015), (-80.000025, 40.000035), (1.234565, -2.345675)], "aocsF~~ggNCBtsmaGccynN"),
]


def test_google_reference_example():
    assert polyline.encode(GOOGLE_POINTS) == GOOGLE
    assert polyline.decode(GOOGLE) == GOOGLE_POINTS


def test_matches_old_copies():
    for coords, want in OLD_OUTPUT:
        assert polyline.encode(coords) == want
        assert encode_polyline(coords) == want  # old name still works


def test_round_trip():
    rng = random.Random(7)
    for _ in range(200):
        n = rng.randint(1, 30)
        pts = [(round(rng.uniform(-180, 180), 5), round(rng.uniform(-90, 90), 5)) for _ in range(n)]
        if n > 2:
            pts[1] = pts[0]  # a repeated point
        s = polyline.encode(pts)
        back = polyline.decode(s)
        assert len(back) == n
        assert np.allclose(back, pts, rtol=0, atol=1e-9)
        assert polyline.encode(back) == s


def test_empty():
    assert polyline.encode([]) == ""
    assert polyline.decode("") == []


def test_scenic_wrapper_is_an_array():
    a = scenic_decode(GOOGLE)
    assert isinstance(a, np.ndarray) and a.dtype == float and a.shape == (3, 2)
    assert a.tolist() == [list(p) for p in GOOGLE_POINTS]
