"""Driveway points along a road are counted the same way np.isin would."""
import unittest

import numpy as np

from pipeline.build import count_in_sorted


class CountInSorted(unittest.TestCase):
    def test_matches_isin(self):
        rng = np.random.default_rng(1)
        ordered = np.unique(rng.integers(0, 3000, 1000))
        for n in (1, 2, 50, 500):
            values = rng.integers(-50, 3100, n)  # some repeated, some past both ends
            self.assertEqual(count_in_sorted(values, ordered), int(np.isin(values, ordered).sum()))

    def test_ends_and_repeats(self):
        ordered = np.array([3, 7, 9])
        self.assertEqual(count_in_sorted(np.array([2, 3, 9, 9, 10]), ordered), 3)

    def test_nothing_to_match(self):
        self.assertEqual(count_in_sorted(np.array([1, 2]), np.array([], dtype=np.int64)), 0)


if __name__ == "__main__":
    unittest.main()


def test_a_guessed_limit_follows_the_curves():
    from pipeline.build import curve_limit

    t = {"step_mph": 5, "table": {"local|35": [20, 55], "local|40": [30, 300], "local|45": [35, 1300],
                                  "local|50": [50, 52000], "state|45": [55, 1200], "state|50": [55, 51000]}}
    assert curve_limit(43, "local", t) == 30      # curves like the Tail of the Dragon (posted 30)
    assert curve_limit(30, "local", t) == 25      # never below the residential default
    assert curve_limit(49, "local", t) == 40      # between steps
    assert curve_limit(53, "local", t) is None    # the curves don't hold the pace down
    assert curve_limit(43, "state", t) == 55      # states post twisty routes 55 as often as not


def test_a_very_twisty_road_is_not_sunk_by_its_low_limit():
    from pipeline.build import overall_score

    ow = {"combine": "geometric", "twisty": 0.5, "speed": 0.5, "flow": 0.0, "speed_floor": [50, 2]}
    dragon = {"twisty": 86, "speed": 47, "flow": 0}
    assert round(overall_score(dragon, ow)) == round((86 * 72) ** 0.5)  # Speed counts as 72
    plain = {"twisty": 60, "speed": 47, "flow": 0}
    assert round(overall_score(plain, ow)) == round((60 * 47) ** 0.5)    # floor 20: its own Speed counts
    assert overall_score(dragon, {k: v for k, v in ow.items() if k != "speed_floor"}) < overall_score(dragon, ow)


def test_a_broken_state_outline_is_not_used():
    # Plan 57: New York's outline was built from a broken border and held none
    # of its roads, so no New York road had a state.
    import shapely
    import shapely.prepared

    from pipeline.build import outline_holds_most

    towns = [(-75.0 + i * 0.1, 42.0 + i * 0.1) for i in range(10)]
    whole = shapely.prepared.prep(shapely.box(-80, 40, -72, 45))
    scrap = shapely.prepared.prep(shapely.box(-74.05, 40.55, -74.0, 40.6))
    assert outline_holds_most(whole, towns)
    assert not outline_holds_most(scrap, towns)
    assert outline_holds_most(scrap, [])
