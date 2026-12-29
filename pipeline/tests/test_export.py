from pipeline.export import encode_polyline, flip


def test_encode_polyline_matches_google_reference():
    # Google's documented example; the app's decoder test uses the same string.
    coords = [(-120.2, 38.5), (-120.95, 40.7), (-126.453, 43.252)]
    assert encode_polyline(coords) == "_p~iF~ps|U_ulLnnqC_mqNvxq`@"


def test_a_one_way_road_drawn_backwards_is_turned_round():
    p = {"elev_profile": [[0, 100], [400, 150], [1000, 120]], "climb_m": 50, "descent_m": 30, "drive_bins": {"d": [1, 2, 3]}, "meets": ["AR 7", None]}
    flip(p)
    assert p == {"elev_profile": [[0, 120], [600, 150], [1000, 100]], "climb_m": 30, "descent_m": 50, "drive_bins": {"d": [3, 2, 1]}, "meets": [None, "AR 7"]}
